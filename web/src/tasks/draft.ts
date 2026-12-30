import { state, startOptions, reviewKey } from "../workspace";
import type { Site, Proposal } from "../types";
export const sites: Site[] = ["admin", "web"];
export interface Draft {
  demo: boolean;
  blind: boolean;
  goal: string;
  route: string;
  rediscover: boolean;
  bug: boolean;
  visible: boolean;
  title: string;
  customTitle: boolean;
  sites: Site[];
  checks: { site: Site; text: string }[];
  mode: "pr" | "tag";
  data: Partial<Record<"pr" | "tag", string[]>>;
  selected: string[];
  minutes: number;
  effectiveGoal: string;
}
export function defaults(demo: boolean) {
  return {
    demo,
    blind: false,
    goal: demo
      ? "在运营后台填写活动标题「夏日推荐」并发布，打开 Web 首页验证出现「夏日推荐」。回到后台下架，刷新 Web 首页验证显示「暂无活动」。"
      : "",
    title: demo ? "首页活动 Banner 发布回归" : "固定站点回归",
    customTitle: false,
    selected: [],
    checks: [],
  };
}
export function initial(): { draft: Draft; proposal?: Proposal } {
  const { pr, restore, demo } = startOptions.value;
  if (restore) {
    const saved = JSON.parse(sessionStorage.getItem(reviewKey.value)!);
    return { draft: saved, proposal: saved };
  }
  const available = sites.filter((s) => state.value.env[s]);
  return {
    draft: {
      ...defaults(!!demo || !available.length),
      route: "",
      rediscover: false,
      bug: false,
      visible: !!pr,
      sites: pr ? ["admin"] : available,
      mode: "pr",
      data: {},
      minutes: 15,
      effectiveGoal: "",
    },
  };
}
export function scope(d: Draft) {
  return d.demo
    ? "Banner · " + (d.bug ? "缺陷示例" : "正常示例")
    : d.blind
      ? "盲测回归"
      : d.selected.join("、") || "固定站点";
}
