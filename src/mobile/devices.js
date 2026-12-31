import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { assert, mobileSites } from "../domain/validation.js";

const run = promisify(execFile);
export const appId = /^[A-Za-z][\w-]*(?:\.[\w-]+)+$/;
const platformName = { ios: "iOS", android: "Android" };
export function mobileConfig(input) {
  const result = {};
  for (const site of mobileSites) {
    const item = input?.[site];
    if (!item) continue;
    assert(
      ["device", site === "ios" ? "simulator" : "emulator"].includes(
        item.kind,
      ) &&
        typeof item.id === "string" &&
        /^[^\s-][^\x00-\x1f]{0,159}$/.test(item.id) &&
        typeof item.app === "string" &&
        item.app.length <= 180 &&
        appId.test(item.app),
      "请为 " + platformName[site] + " 选择设备和已安装的应用",
    );
    result[site] = {
      id: item.id,
      kind: item.kind,
      name: String(item.name || item.id).slice(0, 120),
      app: item.app,
    };
  }
  return result;
}

export function deviceError(message) {
  return new Error(message, { cause: "mobile" });
}
async function cli(args) {
  let raw;
  try {
    raw = (
      await run("agent-device", [...args, "--json"], {
        timeout: 120000,
        maxBuffer: 8 * 1024 * 1024,
      })
    ).stdout;
  } catch (e) {
    if (e.code === "ENOENT")
      throw deviceError("本机未安装 agent-device，安装后请重启 Runner");
    raw = e.stdout;
  }
  let result;
  try {
    result = JSON.parse(raw);
  } catch {}
  if (result?.success && result.data) return result.data;
  const code = result?.error?.code;
  if (code === "DEVICE_IN_USE")
    throw deviceError("设备正在被其他 Agent Device 会话占用");
  throw deviceError(
    "Agent Device 操作未完成，请检查设备连接、解锁与调试授权" +
      (args.includes("ios") ? "，并确认 Xcode 签名" : ""),
  );
}

const active = new Set();
export function createDevices(call = cli) {
  async function list(site) {
    assert(mobileSites.includes(site));
    const { devices } = await call([
      "devices",
      "--platform",
      site,
      "--target",
      "mobile",
    ]);
    return devices
      .filter(
        (d) =>
          d.platform === site &&
          (!d.target || d.target === "mobile") &&
          ["device", site === "ios" ? "simulator" : "emulator"].includes(
            d.kind,
          ),
      )
      .map((d) => ({
        kind: d.kind,
        id: d.kind === "emulator" ? d.name : d.id,
        name: d.name,
        ready: d.booted === true,
        serial: d.id,
      }));
  }
  async function discovery(site) {
    return (await list(site)).map(({ serial, ...d }) => d);
  }
  async function acquire(site, id, kind, session) {
    const find = async () =>
      (await list(site)).find((d) => d.id === id && d.kind === kind);
    let device = await find();
    if (!device || (!device.ready && kind === "device"))
      throw deviceError(platformName[site] + " 设备未连接，请连接并解锁后重试");
    if (!device.ready) {
      await call([
        "boot",
        "--platform",
        site,
        site === "ios" ? "--udid" : "--device",
        id,
        "--session",
        session,
      ]);
      device = await find();
      if (!device?.ready)
        throw deviceError("模拟器尚未就绪，请等待启动完成后重试");
    }
    const command = (...args) =>
      call([
        ...args,
        "--platform",
        site,
        site === "ios" ? "--udid" : "--serial",
        device.serial,
        "--session",
        session,
      ]);
    return { command, device };
  }
  async function withDevices(config, work) {
    const sites = Object.keys(config);
    const keys = sites.map(
      (k) => k + "/" + config[k].kind + "/" + config[k].id,
    );
    if (keys.some((k) => active.has(k)))
      throw deviceError("移动设备正在测试中，请在任务结束后重试");
    keys.forEach((k) => active.add(k));
    const handles = {};
    try {
      for (const site of sites) {
        const { id, kind, app } = config[site];
        const session = "caserelay-" + randomUUID();
        const h = await acquire(site, id, kind, session);
        handles[site] = { ...h, app, session, opened: false };
        const { apps } = await h.command("apps");
        const installed = apps.flatMap((row) => {
          const m =
            typeof row === "string" && row.match(/^(.*?)\s+\(([^()]+)\)$/);
          const bundle = m
            ? m[2]
            : typeof row === "string"
              ? row
              : row.bundleId || row.packageName;
          return appId.test(bundle)
            ? [{ app: bundle, name: m ? m[1] : row.name || bundle }]
            : [];
        });
        handles[site].apps = installed;
        if (app && !installed.some((a) => a.app === app))
          throw deviceError(
            platformName[site] +
              " 设备未安装指定应用，请安装相同测试包或更换设备",
          );
      }
      return await work(handles);
    } finally {
      await Promise.all(
        Object.values(handles)
          .filter((h) => h.opened)
          .map((h) => call(["close", "--session", h.session]).catch(() => {})),
      );
      keys.forEach((k) => active.delete(k));
    }
  }
  return { discovery, withDevices };
}
export const devices = createDevices();
