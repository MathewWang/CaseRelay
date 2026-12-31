import { createHash, createHmac } from "node:crypto";
import { platforms, selectedEnv, assert } from "./validation.js";
import { replayPlan, caseRetry } from "./replay.js";
import { groupCases } from "./cases.js";
import { scriptRecipe } from "./script-recipe.js";
import { checkDataPlan } from "./test-data.js";

// A site identity survives moving to a new machine. Session proof does not.
export function planContext(env, versions, blind, token) {
  const keys = platforms.filter((k) => env[k]);
  const sites = createHash("sha256")
    .update(JSON.stringify([env.repo || "", ...keys.map((k) => [k, env[k]])]))
    .digest("hex");
  const session = createHmac("sha256", token)
    .update(JSON.stringify([sites, ...keys.map((k) => versions[k] ?? null)]))
    .digest("hex");
  return { sites, session, blind: !!blind };
}
export function restorePlan(task, env, sessions, token, blind) {
  const snapshot = task.cloudPlan;
  assert(snapshot && !sessions.locked, "请先在执行设备中恢复登录会话");
  const selected = selectedEnv(env, task.sites),
    versions = sessions.revisions();
  const context = planContext(selected, versions, blind, token);
  const approved = task.status === "approved";
  if (task.dataPlan === scriptRecipe)
    assert(
      versions.web && versions.admin,
      "请先在项目设置登录 Web 和运营后台，再恢复审核用例",
    );
  const original = snapshot.context;
  if (original)
    assert(
      context.sites === original.sites,
      "站点或仓库已变更，请重新生成用例",
    );
  if (approved)
    assert(
      original && original.session === context.session,
      "设备或登录会话已变更，请重跑原用例并重新确认",
    );
  const source = {
    env: selected,
    versions,
    summary: snapshot.summary,
    pending: snapshot.pending,
    changes: snapshot.changes,
    plan: approved ? task.planInputs : snapshot.steps,
    goal: true,
  };
  assert(source.plan?.length, "缺少云端步骤，请重新生成方案");
  const restricted = !!(blind || snapshot.blind);
  let proposal;
  if (!approved && task.parentId && Number.isInteger(task.retryIndex)) {
    const groups = groupCases(source.plan);
    assert(
      snapshot.cases?.length === groups.length &&
        groups.every((g, i) => g.name === snapshot.cases[i].name),
      "原用例和执行记录不匹配，请重新生成",
    );
    proposal = caseRetry(
      { ...source, end: true, cases: snapshot.cases },
      task,
      env,
      versions,
      restricted,
    );
  } else proposal = replayPlan(source, task, env, versions, restricted);
  checkDataPlan(proposal.steps, task.dataPlan);
  if (!approved)
    proposal.summary = [
      original?.session === context.session
        ? "已从云端恢复原用例"
        : "已从云端恢复，请核对当前站点、登录账号和步骤后确认",
      proposal.summary,
    ]
      .filter(Boolean)
      .join("。");
  return proposal;
}
