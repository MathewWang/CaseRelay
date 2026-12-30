import { assert, selectedEnv } from "./validation.js";
import { validateRun } from "./script-plan.js";
import { validateBlind } from "./blind.js";

// Rebuild only plan inputs. Never copy execution state, approval or results.
export function replayPlan(source, task, env, versions, blind) {
  assert(
    source && !source.demo && !source.retry,
    "本机未找到原用例，请重新生成",
  );
  const selected = selectedEnv(env, task.sites);
  assert(
    JSON.stringify(selected) === JSON.stringify(source.env),
    "站点已修改，请重新生成用例",
  );
  assert(
    JSON.stringify(source.versions) === JSON.stringify(versions),
    "登录会话已变更，请重新生成用例",
  );
  const steps = validateRun(source.plan ?? source.steps, task.sites, task);
  if (blind) validateBlind(steps);
  return {
    env: selected,
    versions,
    steps,
    blind,
    summary: source.summary,
    pending: source.pending || [],
    changes: source.changes || [],
  };
}

import { groupCases, setupFor } from "./cases.js";
export function caseRetry(source, task, env, versions, blind) {
  assert(
    source?.end && !source.dataPlan && !source.demo && !source.retry,
    "本机没有可复用的原用例，请补充目标重新生成",
  );
  const group = groupCases(source.plan)[task.retryIndex];
  assert(
    group &&
      ["blocked", "failed"].includes(source.cases?.[task.retryIndex]?.status),
    "找不到对应的原用例",
  );
  const plan = [
    ...setupFor(source, group),
    ...source.plan.slice(group.start, group.end),
  ].map((s) => ({ ...s, caseName: group.name }));
  return {
    ...replayPlan({ ...source, plan }, task, env, versions, blind),
    summary: "仅重测原用例及其必要前置步骤 · " + group.name,
    pending: [],
  };
}
