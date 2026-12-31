import { groupCases, setupFor } from "../domain/cases.js";
const MAX_ATTEMPTS = 3;
export async function executeCases(r, { prepare, closePages, step, save }) {
  let runtime;
  r.cases = groupCases(r.plan).map((g) => ({
    ...g,
    attempts: [],
    status: "idle",
  }));
  for (const [index, g] of r.cases.entries()) {
    if (r.abortRequested) {
      g.status = "blocked";
      g.reason = "发起人已中止任务";
      for (const c of r.plan.slice(g.start, g.end))
        r.results.push({
          label: c.label,
          ok: false,
          skipped: true,
          error: g.reason,
        });
      continue;
    }
    r.liveCase = index + 1 + " · " + g.name;
    const skip = () => !r.dataPlan && r.skipCase === r.liveCase;
    const setup = setupFor(r, g);
    const body = r.plan.slice(g.start, g.end);
    const independent = !r.goal || ["open", "reload"].includes(body[0].action);
    const previous = r.cases[index - 1];
    if (previous && previous.status !== "passed" && !independent) {
      g.status = "blocked";
      g.reason = "依赖的上一个用例未通过";
    } else
      for (let n = 1; n <= MAX_ATTEMPTS; n++) {
        if (r.abortRequested) break;
        const phase = g.name + " · 第 " + n + "/" + MAX_ATTEMPTS + " 次";
        g.status = "running";
        const attempt = {
          number: n,
          setup: [],
          results: [],
          status: "running",
        };
        g.attempts.push(attempt);
        const reset = !runtime || n > 1 || previous?.status !== "passed";
        if (reset) {
          await closePages(runtime);
          runtime = await prepare();
          for (const c of setup) {
            if (skip() || r.abortRequested) break;
            const out = await step(runtime, c, phase + " · 前置");
            attempt.setup.push(out);
            if (!out.ok) break;
          }
        }
        if (!r.abortRequested && attempt.setup.every((s) => s.ok)) {
          for (const [stepIndex, c] of body.entries()) {
            if (skip() || r.abortRequested) break;
            const out = await step(
              runtime,
              c,
              `${phase} · 第 ${stepIndex + 1}/${body.length} 步`,
            );
            attempt.results.push(out);
            save();
            if (!out.ok && r.goal) break;
          }
        }
        const stopped = [...attempt.setup, ...attempt.results].find(
          (s) => s.protected,
        );
        if (stopped) {
          g.status = attempt.status = "blocked";
          g.reason = stopped.error;
          r.error = g.reason;
          break;
        }
        if (r.abortRequested) {
          g.status = attempt.status = "blocked";
          g.reason = "发起人已中止任务";
          r.error = r.error || g.reason;
          break;
        }
        if (skip() && attempt.results.length < body.length) {
          g.status = attempt.status = "skipped";
          g.reason = "发起人跳过剩余步骤";
          break;
        }
        const setupFailed = attempt.setup.some((s) => !s.ok);
        const ok = !setupFailed && attempt.results.every((s) => s.ok);
        attempt.status = ok ? "passed" : setupFailed ? "blocked" : "failed";
        if (ok || n === MAX_ATTEMPTS) {
          g.status =
            !ok && g.attempts.some((a) => a.status === "blocked")
              ? "blocked"
              : attempt.status;
          const error = attempt.results.find((s) => !s.ok);
          if (
            g.status === "failed" &&
            error?.category === "浏览器操作失败" &&
            r.goal &&
            !r.demo
          ) {
            g.status = "blocked";
            g.reason = error.error || "浏览器未能完成操作";
          } else if (g.status === "blocked")
            g.reason = "前置操作未完成，未取得三次有效失败";
          break;
        }
        save();
      }
    const last = g.attempts.at(-1);
    for (const [index, c] of body.entries())
      r.results.push(
        last?.results[index] ?? {
          label: c.label,
          ok: false,
          skipped: true,
          error: g.reason || "同一用例前序步骤未通过",
        },
      );
    save();
  }
  delete r.liveCase;
  delete r.skipCase;
  r.status = r.cases.some((g) => g.status === "failed")
    ? "failed"
    : r.cases.some((g) => g.status === "blocked")
      ? "blocked"
      : r.pending?.length
        ? "partial"
        : r.cases.some((g) => g.status === "skipped")
          ? "completed"
          : "passed";
}
