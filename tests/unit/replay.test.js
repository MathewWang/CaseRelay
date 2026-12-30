import test from "node:test";
import assert from "node:assert/strict";
import { replayPlan } from "../../src/domain/replay.js";
const env = { web: "https://example.test", admin: "", repo: "" };
const versions = { web: "a" };
const task = { sites: ["web"] };
const steps = [
  { action: "open", site: "web" },
  { action: "see", target: "Feed", site: "web" },
];
const source = {
  env,
  versions,
  steps,
  pending: [{ name: "缺少条件" }],
  summary: "Feed",
  changes: [],
};
test("replay accepts pending and executed plans without copying approval or results", () => {
  const expected = replayPlan(source, task, env, versions, false);
  assert.equal(expected.steps.length, 2);
  assert.equal(expected.pending.length, 1);
  assert.equal(expected.steps[1].target, "Feed");
  assert.deepEqual(
    replayPlan(
      {
        ...source,
        steps: undefined,
        plan: steps,
        results: [{}],
        status: "partial",
        teamId: "old",
      },
      task,
      env,
      versions,
      false,
    ),
    expected,
  );
});
test("replay rejects missing plans and changed sites or login, and validates blind actions", () => {
  assert.throws(() => replayPlan(null, task, env, versions, false), /未找到/);
  assert.throws(() => replayPlan(source, task, env, {}, false), /登录/);
  assert.throws(
    () =>
      replayPlan(
        source,
        task,
        { ...env, web: "https://other.test" },
        versions,
        false,
      ),
    /站点/,
  );
  assert.throws(
    () =>
      replayPlan(
        {
          ...source,
          steps: [steps[0], { ...steps[1], action: "click" }, steps[1]],
        },
        task,
        env,
        versions,
        true,
      ),
    /盲测/,
  );
});
