export const scriptRecipe =
  "【分阶段剧本审核】Web 新建原创成年单人剧本 {{testData}}，使用现有额度生成 1 张头像并公开提审。运营后台核对 ID、标题和版本，仅审核通过，不加热。最后在 Web 设为私密并核验。";

// A scene can select a guarded capability, never an arbitrary selector or write.
export function editField(scene) {
  const text = [scene?.title || scene?.name, scene?.steps].join(" ");
  if (
    !/(运营|后台|Opr|admin)/i.test(text) ||
    !/(编辑|修改)/.test(text) ||
    !/(提审|提交审核|送审)/.test(text)
  )
    return;
  if (
    /删除|批量|支付|加热|封面|视频|私有|私密|多人|标题|名字|拒绝|驳回|不提交|禁止提交|已有|他人|头像|标签|分类|权限变更/.test(
      text,
    )
  )
    return;
  if (text.includes("开场白") && text.includes("简介")) return;
  return text.includes("开场白") ? "opening" : "description";
}
export function editScene(task, item) {
  if (task.dataPlan !== scriptRecipe || !item || item.original) return;
  const match = item.name?.match(/^\[P[01]\] 补充 (\d+) · (.+)$/);
  const scene = match && task.scenarios?.[Number(match[1]) - 1];
  if (!scene || scene.title.slice(0, 65) !== match[2]) return;
  return editField(scene);
}

export const scriptPlan = (field) =>
  [
    ["web", "explore", "检查双端登录、审核入口和空白单人表单"],
    ["web", "prepare", "生成 1 张头像并填写唯一测试内容"],
    ["web", "publish", "仅提交一次，记录新建剧本 ID"],
    ["admin", "match", "核对 Web 和待审核记录的 ID、标题、内容及版本"],
    ["admin", "approve", "等待译文就绪，关闭自动加热，仅审核通过"],
    ["admin", "approved", "核对审核结果和线上版本"],
    ...(field
      ? [
          [
            "admin",
            field,
            "仅修改本次剧本的" +
              (field === "opening" ? "开场白" : "简介") +
              "，核对名称和版本后只提交一次",
          ],
          [
            "admin",
            "revision",
            "检测 Conflict，重新定位同一 ID，核对仅新增一个待审版本及修改内容",
          ],
        ]
      : []),
    ["web", "clean", "仅将本次剧本设为私密并刷新核验"],
    ["admin", "verify", "确认无公开版本、无待审核版本"],
  ].map(([site, target, label]) => ({
    site,
    target,
    label,
    action: "stage",
    value: "",
    caseName: field
      ? "[P0] 运营后台编辑剧本并提交审核与清理"
      : "[P0] 单人剧本公开审核与清理",
  }));
