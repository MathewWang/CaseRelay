import test from "node:test";
import assert from "node:assert/strict";
import { preflights } from "../../src/mobile/preflight.js";
import { createDevices, mobileConfig } from "../../src/mobile/devices.js";
import { mobileStep } from "../../src/mobile/driver.js";
import { confirmPlan } from "../../cloud/review.mjs";
import { appSites, selectedEnv } from "../../src/domain/validation.js";
import { validate } from "../../src/domain/plan.js";
import { planContext } from "../../src/domain/cloud-plan.js";

const phone = {
  id: "my-phone",
  kind: "device",
  name: "QA",
  app: "org.example.demo",
};
const sim = { id: "sim1", kind: "simulator", name: "Simulator" };
const project = { id: "one", mobile: { ios: phone } };
const request = { sites: ["ios"], source: "suite", version: "3" };
const fake = (connected = false) => {
  const calls = [];
  const driver = createDevices(async (args) => {
    calls.push(args);
    if (args[0] === "devices")
      return {
        devices: [
          { ...sim, platform: "ios", booted: true },
          ...(connected ? [{ ...phone, platform: "ios", booted: true }] : []),
        ],
      };
    if (args[0] === "apps") return { apps: ["Demo (org.example.demo)"] };
    throw Error("unexpected " + args);
  });
  return { calls, driver };
};
test("actual confirmed steps decide whether a phone is required", () => {
  const steps = (site) => [
    { site, action: "open", caseName: site },
    { site, action: "see", caseName: site, target: "Discover" },
  ];
  const sites = ["web", "admin", "ios", "android"];
  const report = { steps: ["draft"], inputs: sites.flatMap(steps) };
  for (const [selected, expected] of [
    [["web"], []],
    [["web", "admin"], []],
    [["web", "ios"], ["ios"]],
    [["android"], ["android"]],
    [sites, ["ios", "android"]],
  ]) {
    const result = confirmPlan(
      { status: "review", sites, report },
      selected.flatMap(steps),
    );
    assert.deepEqual(appSites(result.report.inputs), expected);
  }
  const env = {
    web: "https://example.test",
    admin: "",
    repo: "",
    ios: phone.app,
  };
  assert.equal(selectedEnv(env, ["web"]).ios, undefined);
  assert.notEqual(
    planContext(env, {}, false, "x").sites,
    planContext({ ...env, ios: "org.other.app" }, {}, false, "x").sites,
  );
});
test("unplugged phone never opens another device; simulator override is local and single-use", async () => {
  const { driver, calls } = fake();
  const checks = preflights(driver);
  const missing = await checks.check(project, request);
  assert.equal(missing.missing.physical, true);
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["devices"],
  );
  const { ticket } = await checks.check(project, {
    ...request,
    choices: { ios: sim.id },
  });
  const task = {
    projectId: "one",
    planRef: "suite",
    suiteVersion: "3",
    mobileTicket: ticket,
  };
  assert.throws(() =>
    checks.consume({ ...task, projectId: "two" }, request.sites),
  );
  assert.throws(() =>
    checks.consume({ ...task, suiteVersion: "4" }, request.sites),
  );
  assert.equal(checks.consume(task, ["ios"]).ios.id, sim.id);
  assert.throws(() => checks.consume(task, ["ios"]));
  assert.equal(project.mobile.ios.id, phone.id);
  assert.ok(calls.every((c) => c.includes("ios") && !c.includes("android")));
  assert.ok(calls.find((c) => c[0] === "apps").includes(sim.id));
  assert.ok((await checks.check(project, request)).missing);
});
test("connected phone passes without a chooser and is exclusive across projects", async () => {
  const { driver } = fake(true);
  const checks = preflights(driver);
  assert.ok((await checks.check(project, request)).ticket);
  await driver.withDevices(project.mobile, async () => {
    await assert.rejects(
      driver.withDevices(project.mobile, async () => {}),
      /测试中/,
    );
  });
  await driver.withDevices(project.mobile, async () => {});
});
test("powered off Android AVD boots by name and subsequent commands use the live serial", async () => {
  let booted = false;
  const driver = createDevices(async (args) => {
    if (args[0] === "devices")
      return {
        devices: [
          {
            platform: "android",
            kind: "emulator",
            name: "QA",
            id: booted ? "emulator-5588" : "QA",
            booted,
          },
        ],
      };
    if (args[0] === "boot") {
      assert.ok(args.includes("--device") && args.includes("QA"));
      booted = true;
      return {};
    }
    assert.ok(args.includes("--serial") && args.includes("emulator-5588"));
    return { apps: ["Demo (org.example.demo)"] };
  });
  await driver.withDevices(
    { android: { id: "QA", kind: "emulator", app: phone.app } },
    async () => {},
  );
  await assert.rejects(
    driver.withDevices(
      { android: { id: "QA", kind: "emulator", app: "org.other.app" } },
      async () => {},
    ),
    /未安装/,
  );
});
test("rejects writes, invalid app IDs and other foreground applications", async () => {
  assert.throws(() =>
    mobileConfig({ ios: { ...phone, app: "https://example.com" } }),
  );
  for (const [action, target] of [
    ["click", "支付"],
    ["fill", "密码"],
    ["scroll", "left"],
  ]) {
    assert.throws(() =>
      validate(
        [
          { site: "ios", action: "open" },
          { site: "ios", action, target },
          { site: "ios", action: "see", target: "ok" },
        ],
        ["ios"],
      ),
    );
  }
  const seen = [];
  const result = await mobileStep(
    {
      app: phone.app,
      command: async (c) => {
        seen.push(c);
        return { package: "other.app" };
      },
    },
    { action: "click", target: "Discover" },
    {},
  );
  assert.equal(result.protected, true);
  assert.deepEqual(seen, ["appstate"]);
});

test("mobile backup restores the app without carrying physical device identity", async () => {
  const { projectBackup } = await import("../../cloud/device-backup.mjs");
  const { prepareProjects } =
    await import("../../src/domain/restore-projects.js");
  const { freshProject } = await import("../../src/storage/projects.js");
  const p = { projectId: "default", project: "App", sites: ["ios"], repo: "" };
  const saved = projectBackup(p, [
    {
      id: "default",
      name: "App",
      kind: "codex",
      ios: phone.app,
      mobile: project.mobile,
      repo: "",
    },
  ]);
  assert(!JSON.stringify(saved).includes(phone.id));
  const [restored] = prepareProjects(
    { projects: [freshProject("default", "默认项目")] },
    saved,
    4317,
  );
  assert.equal(restored.env.ios, phone.app);
  assert.equal(restored.mobile.ios.id, "");
});

test("mobile steps use current refs and stop on a login wall", async () => {
  const calls = [];
  let login = false;
  const handle = {
    app: phone.app,
    command: async (cmd, ...args) => {
      calls.push([cmd, ...args]);
      if (cmd === "appstate") return { appBundleId: phone.app };
      if (cmd === "snapshot")
        return {
          appBundleId: phone.app,
          nodes: login
            ? [{ type: "SecureTextField" }, { label: "Sign in" }]
            : [{ type: "Button", label: "Discover", ref: "e7" }],
        };
    },
  };
  assert.ok(
    (await mobileStep(handle, { action: "click", target: "Discover" }, {})).ok,
  );
  assert.deepEqual(
    calls.find((x) => x[0] === "click"),
    ["click", "@e7"],
  );
  login = true;
  const result = await mobileStep(
    handle,
    { action: "see", target: "Discover" },
    {},
  );
  assert.equal(result.protected, true);
  assert.match(result.error, /登录/);
});
