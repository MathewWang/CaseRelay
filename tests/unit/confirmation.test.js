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

import { pinRoutine, runnerWork } from "../../cloud/review.mjs";
test("pinning is private, stable and separates the original from its new draft", () => {
  const device = {
    id: "d",
    owner: "u",
    projectId: "p",
    project: "P",
    repo: "org/repo",
    sites: ["web"],
  };
  const source = {
    id: "old",
    device: "d",
    owner: "u",
    projectId: "p",
    sites: ["web"],
    status: "passed",
    report: { steps: ["check"] },
    confirmedAt: 10,
  };
  const r = pinRoutine(source, "u", device, "v");
  assert.equal(r.readOnlyBlind, true);
  assert.equal(r.id, pinRoutine(source, "u", device, "v2").id);
  for (const field of ["confirmedAt", "confirmedId", "report", "status"])
    assert.equal(r[field], undefined);
  const draft = {
    routineId: r.id,
    id: "draft",
    reuseId: r.reuseId,
    readOnlyBlind: true,
    status: "queued",
  };
  const work = runnerWork(draft);
  assert.equal(work.sourceId, source.id);
  assert.equal(work.routineId, undefined);
  assert.equal(draft.routineId, r.id);
  assert.equal(runnerWork({ ...draft, status: "approved" }).routineId, r.id);
  const pr = pinRoutine(
    { ...source, pr: 12, dataPlan: "create", report: {} },
    "u",
    device,
    "v",
  );
  assert.equal(pr.pr, 12);
  assert.equal(pr.repo, device.repo);
  assert.equal(pr.dataPlan, "create");
  assert.equal(pr.reuseId, undefined);
  for (const patch of [
    { owner: "other" },
    { routineId: "r" },
    { parentId: "p" },
    { projectId: "other" },
    { sites: ["admin"] },
  ])
    assert.throws(() => pinRoutine({ ...source, ...patch }, "u", device, "v"));
});
