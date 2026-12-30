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
