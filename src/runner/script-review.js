import * as ui from "../browser/script-review.js";
import { dataContext } from "../browser/test-data.js";
import { addresses } from "../domain/validation.js";
import { protect } from "../domain/test-data.js";
import { validateRun } from "../domain/script-plan.js";

const stages = {
  explore: ui.explore,
  async prepare(s) {
    await ui.generate(s);
    await ui.pick(s);
    await ui.crop(s);
    await ui.dismiss(s);
    await ui.fill(s);
  },
  publish: ui.publish,
  async match(s) {
    await ui.verify(s);
    await ui.next(s);
  },
  approve: ui.approve,
  approved: ui.approved,
  description: (s) => ui.edit(s, "简介"),
  opening: (s) => ui.edit(s, "开场白"),
  revision: ui.revision,
  clean: ui.clean,
  verify: ui.all,
};

export async function executeScriptReview(
  r,
  { browser, base, sessions, save },
) {
  const urls = addresses(r, base);
  validateRun(r.plan, Object.keys(urls), r);
  protect(r.use.includes("web") && r.use.includes("admin"), "请登录两个站点");
  const pages = await sessions.openPages(
    browser,
    urls,
    false,
    r.use,
    r.versions,
  );
  await runStages(
    r,
    { ...pages, urls, key: dataContext("").key.slice(0, 21) },
    save,
    stages,
  );
}

// Never restart an uncertain write. Cleanup has its own identity checks and
// must remain reachable even if review or reporting fails.
export async function runStages(r, s, save, actions) {
  const attempt = {
    number: 1,
    setup: [],
    results: r.results,
    status: "running",
  };
  const group = {
    name: r.plan[0].caseName,
    start: 0,
    end: r.plan.length,
    attempts: [attempt],
    status: "running",
  };
  r.cases = [group];
  const errors = [];
  let failed = false;
  for (const c of r.plan) {
    const out = { label: c.label, ok: false };
    const cleanup = c.target === "clean" && s.id;
    const verify = c.target === "verify" && s.private;
    if (errors.length && !cleanup && !verify) out.skipped = true;
    else
      try {
        r.step = c.label + " · " + s.key;
        await actions[c.target](s);
        out.ok = true;
      } catch (e) {
        if (e.cause === "verification") failed = true;
        out.error =
          e.cause === "verification" ||
          e.cause === "data-policy" ||
          e.message.includes("登录会话")
            ? e.message
            : "页面未达到预期状态，请检查登录或控件";
        errors.push(c.label + " · " + out.error);
      }
    if (c.target === "publish" && s.submitted)
      out.label += " · " + s.key + " · " + (s.id || "未取得 ID，请人工核查");
    r.results.push(out);
    try {
      save();
    } catch {
      errors.push("无法保存执行进度");
    }
  }
  if (errors.length) {
    if (s.submitted && !s.private)
      errors.unshift("请人工核对并清理 " + s.key + " " + (s.id || ""));
    group.reason = r.error = errors.join("；");
  }
  r.status =
    group.status =
    attempt.status =
      failed ? "failed" : errors.length ? "blocked" : "passed";
  if (r.status === "passed" && r.pending?.length) r.status = "partial";
}
