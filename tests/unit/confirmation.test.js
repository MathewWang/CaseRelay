import test from "node:test";
import assert from "node:assert/strict";
import { confirmPlan, matchesRoutine } from "../../cloud/review.mjs";
import { runRoutes } from "../../src/routes/runs.js";
const steps = ["open", "see"].map((action) => ({
  site: "web",
  action,
  caseName: "Feed",
  target: action === "see" ? "推荐" : "",
}));
const task = {
  id: "a",
  status: "review",
  routineId: "x",
  device: "d",
  sites: ["web"],
  report: { steps: ["打开", "验证"], inputs: steps },
};
test("confirming a draft only saves the validated version", () => {
  const saved = confirmPlan(task, [...steps, { ...steps[1], target: "热门" }]);
  assert.equal(saved.status, "confirmed");
  assert.match(saved.report.steps[2], /热门/);
  assert.equal(task.report.steps.length, 2);
  assert.throws(() => confirmPlan(saved));
  assert.throws(() => confirmPlan(task, []));
  assert.throws(() =>
    confirmPlan(task, [...steps, { ...steps[1], site: "admin" }]),
  );
  assert.throws(() =>
    confirmPlan({ ...task, report: { ...task.report, blind: true } }, [
      steps[0],
      { ...steps[1], action: "click" },
      steps[1],
    ]),
  );
  assert.ok(matchesRoutine(task, { id: "x", device: "d", sites: ["web"] }));
  assert.ok(
    !matchesRoutine(task, {
      id: "x",
      device: "d",
      sites: ["web"],
      revision: "new",
    }),
  );
});
test("local runs cannot start before confirmation or start twice", () => {
  const run = { id: 1, status: "waiting" };
  const ctx = { state: { runs: [run] } };
  const start = () => runRoutes["/start"](ctx, { id: 1 });
  assert.throws(start);
  runRoutes["/approve"](ctx, { id: 1 });
  assert.equal(run.status, "confirmed");
  start();
  assert.equal(run.status, "queued");
  assert.throws(start);
});
