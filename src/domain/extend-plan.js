import { scriptPlan } from "./script-plan.js";
import { scriptRecipe, editField } from "./script-recipe.js";
import { validateBlind } from "./blind.js";
import { maxSteps, mobileNavigation } from "./plan.js";
import { groupCases } from "./cases.js";
import { checkDataPlan, protect, readAction } from "./test-data.js";
export async function extendPlan(base, task, plan) {
  const steps = [...base.steps],
    pending = [...base.pending];
  const additions = task.scenarios.slice(task.scenarioOffset || 0);
  for (const [index, scenario] of additions.entries()) {
    const name =
      "[" +
      scenario.priority +
      "] 补充 " +
      ((task.scenarioOffset || 0) + index + 1) +
      " · " +
      scenario.title.slice(0, 65);
    try {
      const field = editField(scenario);
      if (
        task.dataPlan === scriptRecipe &&
        field &&
        steps.length === scriptPlan().length &&
        steps.every((s) => s.action === "stage")
      ) {
        steps.splice(0, steps.length, ...scriptPlan(field));
        continue;
      }
      protect(
        !base.steps.some((s) => s.action === "stage"),
        "固定剧本流程每次仅支持一项后台编辑提审（简介或开场白）。可单独补测支持的场景，其他场景请人工核验",
      );
      const extra = await plan(scenario);
      protect(
        JSON.stringify(base.versions) === JSON.stringify(extra.versions) &&
          JSON.stringify(base.env) === JSON.stringify(extra.env),
        "生成期间环境变化，请刷新用例",
      );
      const part = extra.steps;
      protect(
        !extra.pending.length &&
          groupCases(part).length === 1 &&
          part[0]?.action === "open" &&
          part.some((s) => s.action === "see"),
        extra.pending[0]?.needs || "缺少可验证的完整操作路径",
      );
      protect(
        part.every(
          (s) =>
            ["open", "menu", "see", "absent", "reload"].includes(s.action) ||
            (s.action === "click" && readAction.test(s.target)) ||
            (["ios", "android"].includes(s.site) &&
              (s.action === "scroll" ||
                (s.action === "click" && mobileNavigation.test(s.target)))),
        ),
        "需要额外授权或专用测试数据，请人工验证",
      );
      if (base.blind || task.readOnlyBlind) validateBlind(part);
      checkDataPlan(part, "");
      protect(
        steps.length + part.length <= maxSteps,
        "超过步骤上限，请单独验证",
      );
      steps.push(...part.map((s) => ({ ...s, caseName: name })));
    } catch (e) {
      pending.push({
        name,
        expected: scenario.expected,
        needs:
          e.cause === "data-policy"
            ? e.message
            : "未能生成安全步骤，请检查本机 Agent 或手动验证",
      });
    }
  }
  return {
    ...base,
    steps,
    pending,
    summary: [
      base.summary,
      ...additions.map((s) => s.priority + " · " + s.title + " · " + s.steps),
    ].join("\n"),
  };
}
