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
