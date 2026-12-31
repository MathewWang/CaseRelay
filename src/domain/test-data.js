import { groupCases } from "./cases.js";
import { accountMarkers } from "./plan.js";
export const marker = "{{testData}}";
export const loginAction =
  /^(登录|登陆|立即登录|确认登录|下一步|继续|使用密码登录|账号密码登录|邮箱登录|手机号登录|Sign in|Log in|Login|Continue|Next)$/i;
export function protect(condition, reason) {
  if (!condition)
    throw new Error("测试数据保护 · " + reason, { cause: "data-policy" });
}
export const searchField =
  /^(搜索|查找|筛选|关键词|关键字|Search|Filter|Find)/i;
export const filterField =
  /筛选|过滤|^(分类|排序|平台|日期范围|时间范围|filter|sort|category)$/i;
export const titleField = /^(剧本标题|剧本名称|标题|名称|Title|Name)$/i;
export const createEntry = /^(新建|创建|添加)剧本$|^(New|Create) script$/i;
export const submitNew =
  /^(创建|确认创建|提交公开审核|创建并提交审核|提交审核|Create|Submit for review)$/i;
export const recordAction =
  /^(审核通过|通过审核|批准|提交公开审核|提交审核|设为私密|设置私密|删除剧本|删除|Approve|Make private|Delete)$/i;
export const cleanup =
  /^(设为私密|设置私密|删除剧本|删除|Make private|Delete)$/i;
export const readAction =
  /^(查看详情|详情|展开|收起|搜索|查询|筛选|清空筛选|重置筛选|刷新|下一页|上一页|待审核|全部|全部平台|Meta|Google|TikTok|今天|昨天|近\d+天|最近\s*\d+\s*天|Search|View details|Filter|Next|Previous|Refresh)$/i;
export const dangerous =
  /删除|归档|archive|修改|转账|支付|保存|清空(?!筛选)|授权|发布|审核|批准|发送|重置(?!筛选)|编辑|移除|下架|禁用|封禁|退出|点赞|关注|取消订单|delete|save|remove|submit|publish|approve|edit|send|pay|disable|reset|logout/i;

// Validate each independent case, including edits and cached templates, before any navigation.
export function checkDataPlan(steps, instructions) {
  for (const g of groupCases(steps)) {
    let stage = "read";
    let usedAccount = false;
    const verified = new Set();
    for (const s of steps.slice(g.start, g.end)) {
      const t = s.target || "";
      if (
        s.action === "fill" &&
        (s.value === accountMarkers.username ||
          s.value === accountMarkers.password)
      ) {
        usedAccount = true;
        continue;
      }
      if (s.action === "menu")
        protect(
          !dangerous.test(t) ||
            readAction.test(t) ||
            /^(审核管理|审核列表|审核中心|支付记录)$/.test(t),
          "请使用只读菜单",
        );
      if (s.action === "enter")
        protect(false, "不允许回车隐式提交，请使用明确的搜索按钮");
      if (s.action === "clear" && !searchField.test(t)) {
        protect(
          stage === "new" && s.site === "web" && titleField.test(t),
          "只允许清空搜索框或本次新建剧本的标题",
        );
      }
      if (s.action === "select") {
        protect(
          filterField.test(t) &&
            !dangerous.test(t) &&
            !dangerous.test(s.value || ""),
          "禁止在非只读控件「" + t + "」上执行选择",
        );
      }
      if (s.action === "fill" && !searchField.test(t)) {
        protect(
          stage === "new" &&
            s.site === "web" &&
            titleField.test(t) &&
            s.value === marker,
          "只允许填写搜索框或本次新建剧本的唯一标题",
        );
        stage = "named";
      }
      if (s.action === "click") {
        if (usedAccount && loginAction.test(t)) continue;
        if (createEntry.test(t)) {
          protect(
            instructions?.trim() && s.site === "web" && stage === "read",
            "创建前请填写测试数据构造说明，并从 Web 新建入口开始",
          );
          stage = "new";
        } else if (submitNew.test(t) && stage === "named" && s.site === "web")
          stage = "created";
        else if (recordAction.test(t)) {
          protect(
            stage === "created" && verified.has(s.site),
            "仅可操作本次创建并已核验的唯一记录",
          );
          if (cleanup.test(t)) {
            protect(s.site === "web", "只能在创建记录的 Web 端清理");
            stage = "cleaned";
          }
        } else
          protect(
            !dangerous.test(t) || readAction.test(t),
            "禁止操作已有数据「" + t + "」",
          );
      }
      if (s.action === "see" && t === marker && stage === "created")
        verified.add(s.site);
      if (
        stage === "cleaned" &&
        s.site === "web" &&
        s.action === "absent" &&
        t === marker
      )
        stage = "done";
    }
    protect(
      stage === "read" || stage === "done",
      "请在同一条用例中创建、验证并清理本次数据，再验证其从列表消失",
    );
  }
}
