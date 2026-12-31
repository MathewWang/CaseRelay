import { isDeepStrictEqual } from "node:util";
import { validate } from "./plan.js";
import { protect } from "./test-data.js";
import { scriptRecipe } from "./script-recipe.js";
import { scriptPlan } from "./script-recipe.js";
export { scriptPlan };
export function validateRun(steps, sites, task) {
  if (task.dataPlan !== scriptRecipe) return validate(steps, sites);
  const plan = [undefined, "description", "opening"]
    .map(scriptPlan)
    .find((p) => isDeepStrictEqual(steps, p));
  protect(
    !task.demo &&
      !task.blind &&
      !task.pr &&
      !task.changes?.length &&
      sites.includes("web") &&
      sites.includes("admin") &&
      plan,
    "请重新生成完整的双端剧本审核用例",
  );
  return plan;
}
