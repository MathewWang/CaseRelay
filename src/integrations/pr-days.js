import { assert } from "../domain/validation.js";

// Half-open UTC range. Split saturated GitHub search windows, never label a partial response as complete.
export async function datedPulls(repo, { from, until, by }, read) {
  const lo = Date.parse(from),
    hi = Date.parse(until);
  assert(
    ["merged", "created"].includes(by) &&
      Number.isFinite(lo) &&
      Number.isFinite(hi) &&
      lo < hi &&
      hi - lo <= 8 * 864e5 &&
      lo % 1000 === 0 &&
      hi % 1000 === 0,
    "请选择有效日期",
  );
  const iso = (t) => new Date(t).toISOString().replace(".000Z", "Z");
  const retry = "GitHub 搜索结果不完整，请选择单日或稍后重试";
  async function range(start, end) {
    const q = encodeURIComponent(
      `repo:${repo} is:pr ${by}:${iso(start)}..${iso(end - 1000)}`,
    );
    const rows = new Map();
    let total;
    for (let page = 1; page <= 10; page++) {
      const res = await read(
        "search/issues?q=" +
          q +
          "&sort=created&order=desc&per_page=100&page=" +
          page,
      );
      assert(
        !res.incomplete_results && Number.isInteger(res.total_count),
        retry,
      );
      if (page === 1 && res.total_count > 1000) {
        const mid = start + Math.floor((end - start) / 2000) * 1000;
        assert(mid > start, retry);
        return [...(await range(mid, end)), ...(await range(start, mid))];
      }
      total ??= res.total_count;
      assert(total === res.total_count, retry);
      for (const item of res.items) {
        const at =
          by === "merged" ? item.pull_request?.merged_at : item.created_at;
        assert(
          Date.parse(at) >= start &&
            Date.parse(at) < end &&
            Number.isSafeInteger(item.number),
          retry,
        );
        rows.set(item.number, { number: item.number, title: item.title, at });
      }
      if (page * 100 >= total) break;
    }
    assert(rows.size === total, retry);
    return [...rows.values()];
  }
  return (await range(lo, hi)).sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || b.number - a.number,
  );
}
