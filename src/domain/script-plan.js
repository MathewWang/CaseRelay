import { isDeepStrictEqual } from "node:util";
import { validate } from "./plan.js";
import { protect } from "./test-data.js";
import { scriptRecipe } from "./script-recipe.js";
export const scriptPlan = () =>
  [
    ["web", "explore", "检查双端登录、审核入口和空白单人表单"],
    ["web", "prepare", "生成 1 张头像并填写唯一测试内容"],
    ["web", "publish", "仅提交一次，记录新建剧本 ID"],
    ["admin", "match", "核对 Web 和待审核记录的 ID、标题、内容及版本"],
    ["admin", "approve", "等待译文就绪，关闭自动加热，仅审核通过"],
    ["admin", "approved", "核对审核结果和线上版本"],
    ["web", "clean", "仅将本次剧本设为私密并刷新核验"],
    ["admin", "verify", "确认无公开版本、无待审核版本"],
  ].map(([site, target, label]) => ({
    site,
    target,
    label,
    action: "stage",
    value: "",
    caseName: "[P0] 单人剧本公开审核与清理",
  }));
export function validateRun(steps, sites, task) {
  if (task.dataPlan !== scriptRecipe) return validate(steps, sites);
  protect(
    !task.demo &&
      !task.blind &&
      !task.pr &&
      !task.changes?.length &&
      sites.includes("web") &&
      sites.includes("admin") &&
      isDeepStrictEqual(steps, scriptPlan()),
    "请重新生成完整的双端剧本审核用例",
  );
  return scriptPlan();
}
