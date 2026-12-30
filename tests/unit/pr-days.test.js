import test from "node:test";
import assert from "node:assert/strict";
import { datedPulls } from "../../src/integrations/pr-days.js";
const from = "2026-12-29T16:00:00Z",
  until = "2026-12-30T16:00:00Z";
const query = { from, until, by: "merged" };
const item = (number) => ({
  number,
  title: "PR " + number,
  created_at: "2026-12-20T12:00:00Z",
  pull_request: { merged_at: from },
});
test("merged day includes older PRs across all pages and stops before following midnight", async () => {
  const paths = [];
  const rows = await datedPulls("demo/repo", query, async (path) => {
    paths.push(decodeURIComponent(path));
    return {
      total_count: 101,
      items: path.endsWith("page=1")
        ? Array.from({ length: 100 }, (_, n) => item(n + 1))
        : [item(101)],
    };
  });
  assert.equal(rows.length, 101);
  assert.equal(paths.length, 2);
  assert.ok(paths[0].includes("merged:" + from + "..2026-12-30T15:59:59Z"));
  assert.equal(rows[0].number, 101);
});
test("creation day includes open PRs", async () => {
  const rows = await datedPulls(
    "demo/repo",
    { ...query, by: "created" },
    async (path) => {
      assert.match(path, /created%3A/);
      return {
        total_count: 1,
        items: [{ number: 10, created_at: from, title: "open" }],
      };
    },
  );
  assert.equal(rows[0].at, from);
});
test("incomplete or duplicate results are never shown as a complete day", async () => {
  for (const data of [
    { incomplete_results: true, total_count: 0, items: [] },
    { total_count: 2, items: [item(1), item(1)] },
    { total_count: 1, items: [] },
  ]) {
    await assert.rejects(
      datedPulls("demo/repo", query, async () => data),
      /不完整/,
    );
  }
});
test("saturated search splits into non-overlapping windows", async () => {
  let calls = 0;
  const rows = await datedPulls("demo/repo", query, async (path) => {
    calls++;
    if (calls === 1) return { total_count: 1001 };
    const at = decodeURIComponent(path).split("merged:")[1].split("..")[0];
    return {
      total_count: 1,
      items: [{ ...item(calls), pull_request: { merged_at: at } }],
    };
  });
  assert.deepEqual(
    rows.map((p) => p.at),
    ["2026-12-30T04:00:00Z", from],
  );
});
