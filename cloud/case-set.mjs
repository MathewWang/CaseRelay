import { confirmPlan } from "./review.mjs";
import { check } from "./rules.mjs";

// A run owns immutable evidence. Only the root holds the editable definition.
export function definition(root) {
  const inputs =
    root.savedCases?.inputs || root.planInputs || root.report?.inputs;
  check(
    root.confirmedAt &&
      !root.parentId &&
      inputs?.length &&
      !["archived", "cancelled"].includes(root.status),
    "请先生成并确认用例",
  );
  return {
    id: root.id,
    version: root.savedCases?.version || String(root.confirmedAt),
    inputs,
    sites: root.sites,
    blind:
      root.planContext?.blind ??
      root.report?.blind ??
      root.readOnlyBlind ??
      (!root.pr && !root.routineId && !root.dataPlan && !root.goal?.trim()),
  };
}
export function saveDefinition(root, request, version) {
  const current = definition(root);
  check(request.version === current.version, "用例已被更新，请重新打开");
  check(
    Array.isArray(request.inputs) && request.inputs.length,
    "请至少选择一条用例",
  );
  const draft = {
    ...root,
    status: "review",
    report: {
      inputs: current.inputs,
      steps: current.inputs.map((s) => s.label),
      blind: current.blind,
    },
  };
  const checked = confirmPlan(draft, request.inputs);
  const savedCases = { version, inputs: checked.report.inputs };
  return {
    ...root,
    savedCases,
    ...(root.status === "confirmed"
      ? {
          report: {
            ...root.report,
            inputs: savedCases.inputs,
            steps: checked.report.steps,
            pending: [],
          },
        }
      : {}),
  };
}
