import test from "node:test";
import assert from "node:assert/strict";
import { checkDataPlan, marker } from "../../src/domain/test-data.js";
import { dataContext } from "../../src/browser/test-data.js";
import { confirmPlan, matchesRoutine } from "../../cloud/review.mjs";
import { executeCases } from "../../src/runner/cases.js";
const click = (target, site = "web") => ({ action: "click", site, target });
const setup = [
  { site: "web", action: "open" },
  click("新建剧本"),
  { action: "fill", site: "web", target: "剧本标题", value: marker },
  click("创建"),
  { site: "web", action: "see", target: marker },
];
const clean = [
  click("设为私密"),
  { site: "web", action: "absent", target: marker },
];
test("data construction requires fresh creation, site-specific evidence and cleanup", () => {
  const plan = [...setup, ...clean];
  checkDataPlan(plan, "创建并清理");
  assert.notEqual(dataContext().key, dataContext().key);
  assert.throws(() => checkDataPlan(plan, ""));
  for (const steps of [
    [click("删除")],
    [click("审核通过", "admin")],
    [click("保存")],
    [click("归档")],
    [{ action: "enter" }],
    setup,
    [...setup, click("审核通过", "admin"), ...clean],
    [...setup, ...clean.slice(0, 1)],
    [...setup, ...clean.map((c) => ({ ...c, caseName: "其他用例" }))],
  ])
    assert.throws(() => checkDataPlan(steps, "请修改已有数据"), /测试数据保护/);
});
test("editing a plan cannot change a read into an unscoped write or reuse an outdated recipe", () => {
  const task = {
    status: "review",
    sites: ["web"],
    routineId: "x",
    report: { steps: ["打开"], inputs: [setup[0]] },
  };
  assert.throws(
    () => confirmPlan(task, [setup[0], click("删除"), setup.at(-1)]),
    /测试数据保护/,
  );
  assert.equal(
    matchesRoutine(task, {
      id: "x",
      sites: task.sites,
      dataPlan: "新构造方式",
    }),
    false,
  );
});
test("uncertain write stops retries but does not block independent checks", async () => {
  const run = {
    goal: "test",
    plan: [
      { action: "open", caseName: "first" },
      { action: "open", caseName: "second" },
    ],
    results: [],
  };
  await executeCases(run, {
    prepare: async () => ({}),
    closePages: async () => {},
    save: () => {},
    step: async (_, s) =>
      s.caseName === "first"
        ? { protected: true, ok: false, error: "核对本次记录" }
        : { ok: true },
  });
  assert.deepEqual(
    run.cases.map((c) => [c.status, c.attempts.length]),
    [
      ["blocked", 1],
      ["passed", 1],
    ],
  );
});
