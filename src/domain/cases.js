// Indices refer to contiguous steps, so two identically named cases can still be retested separately.
export function groupCases(plan) {
  const groups = [];
  for (const [i, step] of plan.entries()) {
    const name = step.caseName || "基础检查";
    if (groups.at(-1)?.name !== name) groups.push({ name, start: i, end: i });
    groups.at(-1).end = i + 1;
  }
  return groups;
}
export function setupFor(run, group) {
  if (run.setup) return run.setup;
  if (!run.goal || group.start === 0) return [];
  const sites = new Set();
  for (const step of run.plan.slice(group.start, group.end)) {
    if (!sites.has(step.site) && step.action !== "open") sites.add(step.site);
    if (step.action === "open" && !sites.has(step.site))
      sites.add("opened:" + step.site);
  }
  const prefix = run.plan.slice(0, group.start);
  const needed = new Set();
  for (const site of ["admin", "web", "ios", "android"]) {
    if (!sites.has(site) || sites.has("opened:" + site)) continue;
    const start = prefix.findLastIndex(
      (s) => s.site === site && s.action === "open",
    );
    if (start < 0) continue;
    // A reload at a case boundary resets transient form controls.
    const boundary = run.plan.findLastIndex(
      (s, i) =>
        i <= group.start &&
        s.site === site &&
        s.action === "reload" &&
        s.caseName !== run.plan[i - 1]?.caseName,
    );
    for (let i = start; i < group.start; i++) {
      const s = prefix[i];
      if (s.site !== site || ["see", "absent", "url"].includes(s.action))
        continue;
      if (i >= boundary || ["open", "menu"].includes(s.action)) needed.add(i);
    }
  }
  return prefix.filter((_, i) => needed.has(i));
}
export function caseReport(r) {
  return groupCases(r.plan).map((g, i) => {
    const entries = r.results.slice(g.start, g.end);
    const status =
      entries.some((x) => x.skipped) &&
      !entries.some((x) => !x.ok && !x.skipped)
        ? "blocked"
        : entries.some((x) => !x.ok)
          ? "failed"
          : entries.length === g.end - g.start
            ? "passed"
            : "idle";
    return { ...g, status, ...r.cases?.[i] };
  });
}
