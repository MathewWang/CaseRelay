import test from "node:test";
import assert from "node:assert/strict";
import { recoveryWork } from "../../cloud/recovery.mjs";
import { planContext, restorePlan } from "../../src/domain/cloud-plan.js";
import { projectBackup, canRestore } from "../../cloud/device-backup.mjs";
import { prepareProjects } from "../../src/domain/restore-projects.js";
import { freshProject } from "../../src/storage/projects.js";
import { teamCache } from "../../src/storage/team-cache.js";
const env = { repo: "org/demo", admin: "", web: "https://example.test" },
  sessions = { revisions: () => ({ web: "rev" }) };
const steps = [
  { site: "web", action: "open", caseName: "A" },
  { site: "web", action: "see", target: "A", caseName: "A" },
  { site: "web", action: "see", target: "B", caseName: "B" },
];
const base = { owner: "u", device: "d", projectId: "default", sites: ["web"] };
const source = {
  ...base,
  id: "source",
  status: "failed",
  goal: "Read",
  planInputs: steps,
  planContext: planContext(env, sessions.revisions(), false, "token"),
  report: {
    cases: [
      { name: "A", status: "passed" },
      { name: "B", status: "failed" },
    ],
    analysis: "private",
    pending: [
      { name: "X", note: "private" },
      { caseIndex: 1, original: "failed" },
    ],
  },
};
test("cloud replay, fixed reuse and retry work without a local run", async () => {
  for (const ids of [
    { sourceId: source.id },
    { reuseId: source.id },
    { parentId: source.id, retryIndex: 1 },
  ]) {
    const work = await recoveryWork(
      { ...base, ...ids, status: "planning" },
      async () => source,
    );
    assert(!JSON.stringify(work.cloudPlan).includes("private"));
    const result = restorePlan(work, env, sessions, "new-token", false);
    assert.equal(result.steps.length, ids.parentId ? 2 : 3);
    assert.equal(result.pending.length, ids.parentId ? 0 : 1);
    if (ids.parentId)
      assert.deepEqual(
        result.steps.map((s) => s.caseName),
        ["B", "B"],
      );
    assert.match(result.summary, /核对/);
  }
});
test("source cannot cross owners or projects, running tasks are never reconstructed", async () => {
  for (const changed of [
    { device: "x" },
    { owner: "x" },
    { projectId: "x" },
    { dataPlan: "write" },
  ]) {
    const work = await recoveryWork(
      { ...base, sourceId: source.id, status: "planning" },
      async () => ({ ...source, ...changed }),
    );
    assert(work.recoveryError && !work.cloudPlan);
  }
  const running = await recoveryWork(
    { ...base, status: "running", planRef: "source" },
    () => assert.fail(),
  );
  assert(!running.cloudPlan);
});
test("approved plan is bound to its sites, Runner and sessions, and uses reviewed steps", async () => {
  const work = await recoveryWork(
    {
      ...base,
      status: "approved",
      planRef: source.id,
      planInputs: steps.slice(0, 2),
    },
    async () => source,
  );
  assert.equal(
    restorePlan(work, env, sessions, "token", false).steps.length,
    2,
  );
  assert.throws(() => restorePlan(work, env, sessions, "new", false), /确认/);
  assert.throws(
    () => restorePlan(work, env, { revisions: () => ({}) }, "token", false),
    /会话/,
  );
  assert.throws(
    () =>
      restorePlan(
        work,
        { ...env, web: "https://other.test" },
        sessions,
        "token",
        false,
      ),
    /站点/,
  );
  assert.throws(
    () =>
      restorePlan(
        {
          ...work,
          planInputs: [
            ...steps,
            { site: "web", action: "click", target: "删除" },
          ],
        },
        env,
        sessions,
        "token",
        false,
      ),
    /保护/,
  );
});
test("backup allowlist, owner, offline, queue and destination checks", () => {
  const raw = {
    ...env,
    id: "default",
    name: "Site",
    kind: "codex",
    token: "secret",
    files: "secret",
  };
  const d = { ...base, project: "Site", repo: env.repo, backupAt: 1, seen: 0 };
  d.backup = projectBackup(d, [raw]);
  assert(!JSON.stringify(d.backup).includes("secret"));
  assert.throws(() =>
    projectBackup(d, [{ ...raw, web: env.web + "?token=secret" }]),
  );
  for (const args of [
    [d, "wrong", 1, []],
    [d, "u", 1, [{}]],
    [d, "u", 0, []],
    [{ ...d, seen: Date.now() }, "u", 1, []],
  ])
    assert.throws(() => canRestore(...args));
  const items = canRestore(d, "u", 1, []);
  const projects = prepareProjects(
    { projects: [freshProject("default", "默认项目")] },
    items,
    "4317",
  );
  assert.equal(projects[0].env.web, env.web);
  assert.throws(() => prepareProjects({ projects }, items, "4317"));
});
test("cache purge excludes private, unsynced, new and other device runs, rolls back failed saves", () => {
  const old = {
    id: 1,
    end: 5,
    status: "passed",
    syncedDevice: "d",
    teamId: "task",
    cloudSyncedAt: 10,
  };
  const p = {
    runs: [
      old,
      { ...old, id: 2, teamId: null },
      { ...old, id: 3, cloudSyncedAt: null },
      { ...old, id: 4, cloudSyncedAt: Date.now() },
      { ...old, id: 5, syncedDevice: "other" },
    ],
  };
  assert.equal(teamCache([p], "d", null, () => assert.fail()).runs, 1);
  assert.throws(() =>
    teamCache(
      [p],
      "d",
      null,
      () => {
        throw Error();
      },
      true,
    ),
  );
  assert.equal(p.runs.length, 5);
  teamCache([p], "d", null, () => {}, true);
  assert.deepEqual(
    p.runs.map((r) => r.id),
    [2, 3, 4, 5],
  );
});
