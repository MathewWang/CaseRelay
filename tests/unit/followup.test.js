import test from "node:test";
import assert from "node:assert/strict";
import { summarize, settle, unresolved } from "../../cloud/followup.mjs";
const parent = {
  status: "partial",
  report: {
    cases: [{ status: "passed" }],
    steps: ["original"],
    pending: [{ childId: "abc", active: true }, { name: "missing" }],
  },
};
test("a follow-up keeps the original evidence and completes only when every item has an outcome", () => {
  const next = settle(parent, { itemIndex: 0, id: "abc", status: "passed" });
  assert.equal(next.status, "partial");
  assert.equal(unresolved(next), 1);
  assert.equal(parent.report.pending[0].active, true);
  assert.deepEqual(next.report.steps, ["original"]);
  next.report.pending[1].result = "skipped";
  const done = summarize(next);
  assert.equal(done.status, "completed");
  assert.equal(done.progress, "通过 2 条 · 跳过 1 项");
  assert.throws(() =>
    settle(next, { id: "abc", itemIndex: 0, status: "passed" }),
  );
});
test("partial, blocked and cancelled follow-ups still require an explicit decision", () => {
  for (const status of ["blocked", "cancelled", "partial"]) {
    const next = settle(parent, { id: "abc", itemIndex: 0, status });
    assert.equal(unresolved(next), 2);
    assert.equal(next.report.pending[0].active, false);
  }
});
test("closing tasks cannot turn failures or environmental blocks into passes", () => {
  for (const status of ["failed", "blocked"]) {
    const task = summarize({ status, report: { pending: [] } });
    assert.equal(task.status, "completed");
    assert.ok(task.hasIssues);
    assert.match(task.progress, /失败|阻塞/);
  }
  const next = settle(parent, { id: "abc", itemIndex: 0, status: "failed" });
  next.report.pending[1].result = "skipped";
  assert.match(summarize(next).progress, /失败 1 条/);
});

import { taskFilter, followUpStatus } from "../../cloud/followup.mjs";
test("only temporary test tasks count toward the dashboard limit; routine plans and runs stay on the shelf", () => {
  const plans = [],
    runs = [],
    r = { owner: "me", routineId: "r" };
  const rows = [
    { parentId: "main", status: "blocked" },
    { ...r, status: "review", id: "draft" },
    { ...r, status: "archived" },
    { ...r, status: "confirmed", owner: "other" },
    { ...r, status: "blocked", planRef: "r", id: "execution" },
    { id: "main", status: "partial" },
    { id: "normal", status: "review" },
  ];
  assert.deepEqual(
    rows.filter(taskFilter("me", plans, runs)).map((t) => t.id),
    ["main", "normal"],
  );
  assert.deepEqual(
    plans.map((t) => t.id),
    ["draft"],
  );
  assert.deepEqual(
    runs.map((t) => t.id),
    ["execution"],
  );
  assert.equal(
    followUpStatus({
      pending: [
        { active: true, result: "review" },
        { active: false, result: "blocked" },
      ],
    }),
    "review",
  );
});

import { present, actionable } from "../../cloud/followup.mjs";
import { clean, brief, eventFor } from "../../cloud/conversation.mjs";
test("historical blocked cases stay actionable independently of completed follow-ups", () => {
  const t = {
    status: "completed",
    hasIssues: true,
    report: {
      pending: [{ result: "skipped" }, { result: "passed" }],
      cases: [{ status: "blocked", name: "web" }, { status: "passed" }],
    },
  };
  const v = present(t);
  assert.equal(v.hasFailure, false);
  assert.equal(v.remaining, 1);
  assert.equal(v.status, "blocked");
  assert.equal(t.report.pending.length, 2);
  const p = actionable(t);
  Object.assign(p.report.pending[2], { active: true, childId: "x" });
  const done = settle(p, { id: "x", itemIndex: 2, status: "passed" });
  assert.equal(done.status, "completed");
  assert.equal(done.hasIssues, false);
  assert.equal(done.progress, "通过 3 条 · 跳过 1 项");
  assert.equal(done.report.cases[0].status, "blocked");
  p.report.cases[0].status = "failed";
  assert.equal(
    present(
      settle(p, { id: "x", itemIndex: 2, status: "passed", loadScope: "web" }),
    ).status,
    "failed",
  );
});
test("chat context excludes secrets and hidden inputs", () => {
  const t = {
    status: "blocked",
    goal: "密码：example",
    report: { inputs: [{ value: "private" }], error: "token=abc" },
  };
  assert.doesNotMatch(brief(t), /private|example|abc/);
  assert.doesNotMatch(eventFor(t).text, /example/);
  assert.doesNotMatch(
    clean("test@example.com https://example.com/"),
    /example/,
  );
});

import { executeCases } from "../../src/runner/cases.js";
test("live skip stops only the matching case and never skips self-created data", async () => {
  for (const dataPlan of ["", "protected"]) {
    const run = {
      goal: "test",
      dataPlan,
      results: [],
      plan: [
        { caseName: "A", action: "open" },
        { caseName: "A", action: "see" },
        { caseName: "B", action: "open" },
        { caseName: "B", action: "see" },
      ],
    };
    await executeCases(run, {
      prepare: async () => ({}),
      closePages: async () => {},
      save: () => {},
      step: async (_, c) => {
        if (c.caseName === "A") run.skipCase = run.liveCase;
        return { ok: true };
      },
    });
    assert.deepEqual(
      run.cases.map((g) => g.status),
      [dataPlan ? "passed" : "skipped", "passed"],
    );
    assert.equal(run.status, dataPlan ? "passed" : "completed");
  }
});
import { detail } from "../../cloud/followup.mjs";
test("final case results preserve failures after a limited check or skip, and group by index", () => {
  const task = {
    status: "completed",
    report: {
      cases: ["blocked", "failed", "failed"].map((status) => ({
        name: "same",
        status,
      })),
      pending: [
        { caseIndex: 0, result: "passed" },
        { caseIndex: 1, result: "passed", limited: true },
        { caseIndex: 2, result: "skipped" },
      ],
    },
  };
  const view = detail(task);
  assert.deepEqual(
    view.report.cases.map((c) => c.finalStatus),
    ["passed", "failed", "failed"],
  );
  assert.equal(view.progress, "通过 1 条 · 失败 2 条");
  assert.equal(task.report.cases[0].finalStatus, undefined);
});
