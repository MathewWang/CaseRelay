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
