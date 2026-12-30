import test from "node:test";
import assert from "node:assert/strict";
import { appendScenario, runnerWork } from "../../cloud/review.mjs";
import { feedbackDraft } from "../../src/agents/feedback.js";
import { extendPlan } from "../../src/domain/extend-plan.js";
const scenario = {
  priority: "P0",
  title: "筛选",
  precondition: "登录",
  symptom: "Conflict",
  steps: "刷新",
  expected: "筛选可见",
};
const base = {
  steps: [{ action: "open" }, { action: "see", target: "原用例" }],
  pending: [],
  summary: "原用例",
};
test("only reviewed scenario fields are stored and duplicates rejected", async () => {
  const provider = {
    invoke: async (a, p, s, bytes) => {
      assert.match(p, /不可信/);
      assert.equal(bytes.length, 4);
      return { ...scenario, image: "secret" };
    },
  };
  const ctx = { provider, state: { agent: {} } };
  const draft = await feedbackDraft(ctx, {
    image: "data:image/jpeg;base64,/9j/2Q==",
  });
  assert.deepEqual(draft, scenario);
  await assert.rejects(
    feedbackDraft(ctx, { image: "data:image/jpeg;base64,bad" }),
  );
  await assert.rejects(feedbackDraft(ctx, {}));
  const scenarios = appendScenario({}, { ...draft, image: "secret" });
  assert.deepEqual(scenarios, [scenario]);
  assert.throws(() => appendScenario({ scenarios }, scenario));
  assert.throws(() => appendScenario({}, { ...scenario, title: "" }));
  const task = {
    status: "queued",
    reuseId: "confirmed",
    routineId: "existing",
    scenarios,
  };
  assert.equal(runnerWork(task).sourceId, "confirmed");
  assert.equal(task.sourceId, undefined);
});
test("only new safe cases are appended, restricted steps remain pending", async () => {
  const task = { scenarios: [scenario, scenario], scenarioOffset: 1 };
  const result = await extendPlan(base, task, async () => base);
  assert.deepEqual(result.steps.slice(0, 2), base.steps);
  assert.equal(result.steps.length, 4);
  assert.match(result.steps[2].caseName, /补充 2/);
  const unsafe = await extendPlan(base, task, async () => ({
    ...base,
    steps: [...base.steps, { action: "click", target: "确认提交审核" }],
  }));
  assert.deepEqual(unsafe.steps, base.steps);
  assert.equal(unsafe.pending.length, 1);
  const stage = await extendPlan(
    { ...base, steps: [{ action: "stage" }] },
    task,
    async () => base,
  );
  assert.match(stage.pending[0].needs, /固定剧本/);
  assert.equal(base.pending.length, 0);
});
