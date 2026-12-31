import { runnerWork } from "./review.mjs";

// Supply only replay inputs, never the original approval, screenshots or execution state.
export async function recoveryWork(task, load) {
  const work = runnerWork(task);
  const preparing = ["queued", "planning"].includes(task.status);
  const retry =
    preparing &&
    task.parentId &&
    Number.isInteger(task.retryIndex) &&
    !task.instruction &&
    !task.dataPlan;
  const id = preparing
    ? retry
      ? task.parentId
      : work.sourceId
    : task.status === "approved"
      ? task.planRef || task.id
      : null;
  if (!id) return work;
  const source = id === task.id ? task : await load(id);
  if (
    !source ||
    source.id !== id ||
    source.owner !== task.owner ||
    source.device !== task.device ||
    source.projectId !== task.projectId ||
    (source.dataPlan || "") !== (task.dataPlan || "") ||
    !task.sites.every((k) => source.sites.includes(k))
  )
    return { ...work, recoveryError: "找不到同一项目的原方案，请重新生成" };
  const report = source.report || {};
  const steps = preparing
    ? (!retry && task.reuseId && source.savedCases?.inputs) ||
      source.planInputs ||
      report.inputs
    : task.planInputs;
  if (!steps?.length) return work; // pre-upgrade proposal
  const pending = (report.pending || [])
    .filter((p) => !p.original && p.caseIndex === undefined)
    .map(({ name, expected, needs }) => ({ name, expected, needs }));
  const plan = {
    context: (!preparing && task.planContext) || source.planContext,
    blind: source.planContext?.blind ?? report.blind ?? source.readOnlyBlind,
    summary: report.summary,
    changes: report.changes,
    pending:
      task.stable || (preparing && !retry && source.savedCases) ? [] : pending,
    ...(preparing ? { steps } : {}),
    ...(retry
      ? { cases: report.cases?.map(({ name, status }) => ({ name, status })) }
      : {}),
  };
  return { ...work, cloudPlan: plan };
}
