import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "../../src/domain/plan.js";
import { createPlanner } from "../../src/agents/planner.js";
import { changes } from "../../src/integrations/github.js";
const open = { action: "open", site: "web" };
const see = { action: "see", site: "web", target: "Welcome" };
test("plans require a permitted site, explicit open and visible verification", () => {
  assert.throws(() => validate([open], ["web"]), /可见性/);
  assert.throws(() => validate([see], ["web"]), /先打开/);
  assert.throws(() => validate([open, see], ["admin"]), /站点/);
  assert.throws(
    () =>
      validate(
        [open, { ...see, action: "fill", target: "密码" }, see],
        ["web"],
      ),
    /手动登录/,
  );
});
test("invalid provider output is presented as pending, never executed", async () => {
  const agent = createPlanner({
    invoke: async () => ({ summary: "test", steps: [see], pending: [] }),
  });
  const result = await agent.makePlan({}, { demo: true }, { web: {} });
  assert.deepEqual(result.steps, []);
  assert.match(result.pending[0].needs, /先打开/);
});
const meta = {
  title: "demo",
  changed_files: 2,
  head: { sha: "head" },
  base: { sha: "base" },
};
test("only eligible patches reach the planner", async () => {
  const [pr] = await changes("owner/repo", [1], async (path) =>
    path.includes("/files")
      ? [
          { filename: ".env", patch: "excluded" },
          { filename: "app.js", patch: "ok" },
        ]
      : meta,
  );
  assert.deepEqual(pr.patches, [{ file: "app.js", patch: "ok" }]);
  assert.equal(pr.partial, true);
});
test("a PR changing during pagination must be re-read", async () => {
  let version = 0;
  await assert.rejects(
    changes("owner/repo", [1], async (path) =>
      path.includes("/files") ? [] : { ...meta, head: { sha: ++version } },
    ),
    /更新/,
  );
});

test("navigation overflow keeps whole cases and lists deferred cases", async () => {
  const steps = Array.from({ length: 13 }, (_, i) =>
    [open, see].map((s) => ({ ...s, caseName: "case" + i })),
  ).flat();
  const planner = createPlanner({
    invoke: async () => ({ steps, summary: "test", pending: [] }),
  });
  const r = await planner.makePlan(
    {},
    { demo: true },
    { web: { navigation: { route: ["menu1", "menu2"] } } },
  );
  assert.equal(r.steps.length, 48);
  assert.equal(r.steps.at(-1).action, "see");
  assert.equal(r.pending.length, 1);
  assert.equal(r.pending[0].name, "case12");
  assert.match(r.pending[0].needs, /52 步/);
  assert.deepEqual(validate(r.steps, ["web"]), r.steps);
});
test("an invalid case cannot supply setup for later cases", async () => {
  const steps = [
    { ...open, caseName: "bad" },
    { ...see, action: "fill", target: "密码", caseName: "bad" },
    { ...see, caseName: "bad" },
    { ...see, caseName: "dependent" },
    open,
    see,
  ];
  const r = await createPlanner({
    invoke: async () => ({ steps, summary: "", pending: [] }),
  }).makePlan({}, { demo: true }, { web: {} });
  assert.equal(r.steps.length, 2);
  assert.deepEqual(
    r.pending.map((c) => c.name),
    ["bad", "dependent"],
  );
});
test("a missing visible check gets one bounded repair, no fabricated assertion", async () => {
  let calls = 0;
  const planner = createPlanner({
    invoke: async () => ({
      steps: ++calls === 1 ? [open] : [open, see],
      pending: [],
      summary: "",
    }),
  });
  const r = await planner.makePlan({}, { demo: true }, { web: {} });
  assert.equal(calls, 2);
  assert.equal(r.steps.length, 2);
  assert.throws(() => validate([open], ["web"]), /缺少可见性/);
});
test("team plans rank independent P0/P1 cases and limit pending and daily scope", async () => {
  const pair = (priority, caseName) =>
    [open, see].map((step) => ({ ...step, priority, caseName }));
  const agent = createPlanner({
    invoke: async () => ({
      steps: [
        ...pair("P2", "style"),
        ...pair("P1", "detail"),
        ...pair("P0", "feed"),
        ...pair("P1", "more"),
        ...pair("P0", "feed"),
      ],
      pending: ["P2", "P1", "P0"].map((priority) => ({
        priority,
        name: "data",
      })),
    }),
  });
  for (const caseLimit of [1, 2]) {
    const plan = await agent.makePlan(
      {},
      { demo: true, caseLimit },
      { web: { navigation: { route: ["home"] } } },
    );
    assert.equal(plan.steps.length, 3 * caseLimit);
    assert.deepEqual(
      [...new Set(plan.steps.map((x) => x.caseName))],
      ["[P0] feed", "[P1] detail"].slice(0, caseLimit),
    );
    assert.equal(plan.pending.length, caseLimit);
    assert.equal(plan.pending[0].name, "[P0] data");
  }
});
