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
