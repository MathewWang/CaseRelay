import { setTimeout as wait } from "node:timers/promises";
import path from "node:path";
import { mobileNavigation } from "../domain/plan.js";
import { mobileSites } from "../domain/validation.js";
import { devices, deviceError } from "./devices.js";

async function open(h) {
  // Reset navigation between cases without clearing app data or logging out.
  h.opened = true;
  await h.command("open", h.app, "--relaunch");
}
async function foreground(h) {
  const current = await h.command("appstate");
  if ((current.package || current.appBundleId) !== h.app)
    throw deviceError("当前未显示指定测试应用，已停止手机操作");
}
async function screen(h) {
  await foreground(h);
  const snap = await h.command("snapshot");
  if (snap.appBundleId !== h.app || !Array.isArray(snap.nodes))
    throw deviceError("无法读取指定应用的界面，请检查设备权限");
  if (
    snap.nodes.some(
      (n) =>
        (n.password || /securetext/i.test(n.type)) && n.visibleToUser !== false,
    ) &&
    snap.nodes.some((n) => /^(?:登录|立即登录|sign in|log in)$/i.test(n.label))
  ) {
    throw deviceError("请先在所选设备登录测试账号，再开始回归");
  }
  const nodes = snap.nodes.filter(
    (n) =>
      (!n.bundleId || n.bundleId === h.app) &&
      n.visibleToUser !== false &&
      !/^android:id\//.test(n.identifier || "") &&
      !/secure|password|textfield|edittext|keyboard|^Application$|^Window$/i.test(
        n.type,
      ) &&
      !n.password &&
      (n.label || n.identifier),
  );
  if (!nodes.length || snap.snapshotQuality?.state === "empty")
    throw deviceError("未读取到应用控件，请检查应用是否已加载或被系统弹窗遮挡");
  return nodes;
}
function safeLabels(nodes) {
  return [
    ...new Set(
      nodes
        .filter((n) => n.label)
        .map((n) => String(n.label).trim())
        .filter(
          (t) =>
            t.length >= 2 &&
            t.length <= 64 &&
            !/\d{5}|@|https?:|密码|验证码|token|password|[\r\n]/i.test(t),
        ),
    ),
  ].slice(0, 60);
}
export async function inspectMobile(state, env) {
  const config = {};
  for (const site of mobileSites)
    if (env[site]) {
      const target = state.mobile?.[site];
      if (!target?.id || target.app !== env[site])
        throw deviceError("请在本机项目设置中重新选择 " + site + " 设备");
      config[site] = target;
    }
  if (!Object.keys(config).length) return {};
  return devices.withDevices(config, async (handles) => {
    const outline = {};
    for (const [site, h] of Object.entries(handles)) {
      await open(h);
      const labels = safeLabels(await screen(h));
      outline[site] = {
        text: labels.join("\n"),
        landmarks: labels,
        controls: labels.filter((t) => mobileNavigation.test(t)),
      };
    }
    return outline;
  });
}
export async function mobileStep(h, c, r, dir, file) {
  const result = { label: c.label, ok: true };
  try {
    if (["open", "reload"].includes(c.action)) {
      await open(h);
      await foreground(h);
    } else if (c.action === "scroll" && ["up", "down"].includes(c.target)) {
      await screen(h);
      await h.command("scroll", c.target);
    } else {
      const matches = async () =>
        (await screen(h)).filter((n) =>
          [n.label, n.identifier].includes(c.target),
        );
      let found = await matches();
      if (c.action === "click" && mobileNavigation.test(c.target)) {
        const buttons = found.filter(
          (n) =>
            n.enabled !== false &&
            n.hittable !== false &&
            (n.clickable || /button|tab|link/i.test(n.type)) &&
            /^e\d+$/.test(n.ref),
        );
        if (buttons.length !== 1)
          throw deviceError("未找到唯一可点击的只读导航控件");
        await h.command("click", "@" + buttons[0].ref);
        await foreground(h);
      } else if (["see", "absent"].includes(c.action)) {
        const expected = c.action === "see";
        for (
          let i = 0;
          i < 3 && !!found.length !== expected && !r.abortRequested;
          i++
        ) {
          await wait(600);
          found = await matches();
        }
        if (!!found.length !== expected) {
          result.ok = false;
          result.category = "页面验证未通过";
          result.error =
            (expected ? "未显示" : "仍可见") + "「" + c.target + "」";
          if (r.mobileEvidence) {
            await foreground(h);
            await h
              .command("screenshot", path.resolve(dir, file))
              .then(() => (result.shot = file))
              .catch(() => {});
          }
        }
      } else throw deviceError("未授权的手机动作");
    }
  } catch (e) {
    return {
      ...result,
      ok: false,
      protected: true,
      category: "移动设备异常",
      error:
        e.cause === "mobile" ? e.message : "设备未就绪，请检查连接和应用权限",
    };
  }
  return result;
}
