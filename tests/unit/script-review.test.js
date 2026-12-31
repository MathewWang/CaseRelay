import test from "node:test";
import assert from "node:assert/strict";
import { planningRoutes } from "../../src/routes/planning.js";
import { runRoutes } from "../../src/routes/runs.js";
import { scriptRecipe } from "../../src/domain/script-recipe.js";
import { scriptPlan, validateRun } from "../../src/domain/script-plan.js";
import { runStages } from "../../src/runner/script-review.js";
import { confirmPlan } from "../../cloud/review.mjs";
import { replayPlan } from "../../src/domain/replay.js";

test("staged plan survives review and replay without generating an avatar", async () => {
  const sites = ["web", "admin"],
    env = { web: "https://web.example", admin: "https://admin.example" };
  const state = { runs: [], env, agent: {} };
  const ctx = {
    state,
    allRuns: () => [],
    sessions: {
      sessionInfo: () => sites,
      revisions: () => ({}),
      list: () => [],
    },
  };
  const task = {
    dataPlan: scriptRecipe,
    sites,
    goal: "script",
    title: "review",
  };
  await assert.rejects(
    planningRoutes["/generate"](ctx, { ...task, sites: ["admin"] }),
  );
  const proposal = await planningRoutes["/generate"](ctx, task);
  const review = confirmPlan({
    status: "review",
    ...task,
    report: {
      inputs: proposal.steps,
      steps: proposal.steps.map((c) => c.label),
    },
  });
  assert.equal(review.status, "confirmed");
  runRoutes["/run"](ctx, { ...task, ...proposal, steps: review.report.inputs });
  assert.equal(state.runs[0].status, "waiting");
  assert.deepEqual(
    replayPlan(state.runs[0], task, env, {}, false).steps,
    scriptPlan(),
  );
  assert.throws(() => validateRun(scriptPlan().slice(0, -1), sites, task));
  assert.throws(() => validateRun(scriptPlan(), sites, {}));
});
for (const failure of [
  "none",
  "publish",
  "match",
  "approve",
  "approved",
  "clean",
]) {
  test("stages stop safely on " + failure, async () => {
    const r = { plan: scriptPlan(), results: [] },
      calls = [];
    const actions = Object.fromEntries(
      r.plan.map((c) => [
        c.target,
        async (s) => {
          calls.push(c.target);
          if (c.target === "publish") s.submitted = true;
          if (failure === c.target) throw Error("timeout");
          if (c.target === "publish") s.id = "fresh";
          if (c.target === "clean") s.private = true;
        },
      ]),
    );
    await runStages(r, { key: "CR-test" }, () => {}, actions);
    assert.equal(r.status, failure === "none" ? "passed" : "blocked");
    assert.equal(calls.length, new Set(calls).size);
    assert.equal(calls.includes("clean"), failure !== "publish");
    assert.equal(
      calls.includes("verify"),
      !["publish", "clean"].includes(failure),
    );
    if (failure === "match") assert(!calls.includes("approve"));
    if (["publish", "clean"].includes(failure))
      assert.match(r.error, /人工核对/);
  });
}
import { extendPlan } from "../../src/domain/extend-plan.js";
import { editScene } from "../../src/domain/script-recipe.js";
test("routine and historical follow-up use the same one-avatar plan with exact cleanup boundaries", async () => {
  const sites = ["web", "admin"];
  const scene = {
    title: "运营后台编辑剧本并提交审核",
    steps: "编辑测试剧本 → 修改内容 → 确认提交审核",
    priority: "P0",
  };
  const task = {
    dataPlan: scriptRecipe,
    scenarios: [scene],
    sites,
    goal: "回归",
  };
  const item = { name: "[P0] 补充 1 · " + scene.title };
  const scriptCheck = editScene(task, item);
  assert.equal(scriptCheck, "description");
  assert.equal(editScene(task, { name: item.name + "其他" }), undefined);
  const combined = await extendPlan({ steps: scriptPlan(), pending: [] }, task);
  assert.equal(combined.pending.length, 0);
  const ctx = {
    state: {
      env: { web: "https://web.invalid", admin: "https://admin.invalid" },
    },
    sessions: { sessionInfo: () => sites, revisions: () => ({}) },
  };
  const supplement = { ...task, supplement: true, scriptCheck };
  const p = await planningRoutes["/generate"](ctx, supplement);
  assert.deepEqual(p.steps, combined.steps);
  assert.deepEqual(
    validateRun(p.steps, sites, task),
    scriptPlan("description"),
  );
  assert.equal(p.steps.filter((s) => s.target === "prepare").length, 1);
  assert.throws(() => validateRun(p.steps.slice(0, -1), sites, task));
  await assert.rejects(
    planningRoutes["/generate"](ctx, { ...supplement, scriptCheck: "delete" }),
  );
  const viaAgent = await planningRoutes["/generate"](
    { ...ctx, provider: { invoke: async () => ({ field: "opening" }) } },
    { ...supplement, scriptNote: "改开场白" },
  );
  assert.deepEqual(viaAgent.steps, scriptPlan("opening"));
});
import { present } from "../../cloud/followup.mjs";
test("legacy follow-up advertises automation, manual verification is never counted as skipped", () => {
  const t = {
    dataPlan: scriptRecipe,
    scenarios: [{ title: "运营后台编辑剧本并提交审核" }],
    status: "partial",
    report: {
      cases: [{ status: "passed" }],
      pending: [{ name: "[P0] 补充 1 · 运营后台编辑剧本并提交审核" }],
    },
  };
  assert.equal(present(t).actionHint, "可自动补测");
  for (const result of ["passed", "failed"]) {
    Object.assign(t.report.pending[0], { result, manual: true });
    t.status = "completed";
    const outcome = present(t);
    assert.equal(
      outcome.progress,
      result === "passed" ? "通过 2 条" : "通过 1 条 · 失败 1 条",
    );
    assert.equal(outcome.status, result === "passed" ? "completed" : "failed");
  }
});
