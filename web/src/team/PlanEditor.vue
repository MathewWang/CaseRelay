<script setup lang="ts">
import { platformName, isMobile } from "./mobile";
function choices(site: string) {
  if (props.blind) return ["open", "see", "reload"];
  return isMobile(site)
    ? ["open", "see", "absent", "click", "scroll", "reload"]
    : Object.keys(actions).filter((a) => a !== "scroll");
}
import { computed, ref, watch } from "vue";
import { ChevronRight, Pencil, Plus } from "lucide-vue-next";
import { scriptPlan } from "../../../src/domain/script-recipe.js";
import type { CaseStep } from "./client";
const props = defineProps<{
  inputs: CaseStep[];
  sites: string[];
  blind?: boolean;
}>();
const output = defineModel<CaseStep[] | undefined>();
const actions: Record<string, string> = {
  open: "打开站点",
  scroll: "滚动",
  reload: "刷新页面",
  see: "验证可见",
  click: "点击",
  hover: "悬浮",
  fill: "填写",
  select: "选择",
  clear: "清空",
  enter: "回车",
  absent: "验证消失",
  url: "验证地址",
  menu: "进入菜单",
};
const locked = computed(() => props.inputs.some((s) => s.action === "stage"));
const groups = ref<
  {
    name: string;
    steps: CaseStep[];
    selected: boolean;
    open: boolean;
    editing: boolean;
  }[]
>([]);
watch(
  () => JSON.stringify(props.inputs),
  () => {
    const list: typeof groups.value = [];
    for (const s of props.inputs) {
      if (list.at(-1)?.name !== s.caseName)
        list.push({
          name: s.caseName,
          steps: [],
          selected: true,
          open: false,
          editing: false,
        });
      list.at(-1)!.steps.push({ ...s });
    }
    groups.value = list;
  },
  { immediate: true },
);
const chosen = computed(() => groups.value.filter((g) => g.selected));
const selected = computed(() =>
  chosen.value.flatMap((g) =>
    g.steps.map((s) => ({ ...s, caseName: g.name.trim() })),
  ),
);
const problem = computed(() => {
  if (!chosen.value.length) return "请至少选择一条用例";
  if (locked.value) return "";
  if (selected.value.length > 48) return "所选步骤超过 48 步，请减少用例或步骤";
  if (JSON.stringify(selected.value) === JSON.stringify(props.inputs))
    return "";
  const seen = new Set<string>();
  for (const g of chosen.value) {
    const name = g.name.trim();
    if (!name || seen.has(name)) return "所选用例名称不能为空或重复";
    seen.add(name);
    if (
      g.steps[0]?.action !== "open" ||
      !g.steps.some((s) => s.action === "see")
    )
      return name + " 需从打开站点开始，并包含可见文字验证";
    const sites = new Set<string>();
    for (const s of g.steps) {
      if (!choices(s.site).includes(s.action))
        return name + " 请重新选择当前平台支持的动作";
      if (s.action === "open") sites.add(s.site);
      if (s.action === "select" && !s.value?.trim())
        return name + " 需要填写选项文字";
      if (!sites.has(s.site)) return name + " 需要先打开对应站点";
      if (!["open", "reload", "enter"].includes(s.action) && !s.target.trim())
        return name + " 有未填写的步骤";
    }
  }
  return "";
});
watch(
  [selected, problem],
  () => {
    output.value = problem.value
      ? []
      : JSON.stringify(selected.value) === JSON.stringify(props.inputs)
        ? undefined
        : selected.value;
  },
  { immediate: true, flush: "sync" },
);
function scriptVariant(event: Event) {
  const value = (event.target as HTMLSelectElement).value;
  const steps = scriptPlan(value || undefined);
  groups.value = [
    {
      name: steps[0].caseName,
      steps,
      open: true,
      editing: false,
      selected: true,
    },
  ];
}
function add() {
  let n = groups.value.length + 1;
  while (groups.value.some((g) => g.name === "补充用例 " + n)) n++;
  const name = "补充用例 " + n;
  groups.value.push({
    name,
    open: true,
    editing: true,
    selected: true,
    steps: ["open", "see"].map((action) => ({
      caseName: name,
      action,
      site: props.sites[0],
      target: "",
      value: "",
    })),
  });
}
function actionTitle(site: string, action: string) {
  if (isMobile(site) && action === "open") return "打开应用";
  if (isMobile(site) && action === "reload") return "重新打开应用";
  return actions[action];
}
function describe(s: CaseStep) {
  if (s.action === "stage") return s.label;
  return (
    (s.scope ? "在「" + s.scope + "」内" : "") +
    (actionTitle(s.site, s.action) || s.label || s.action) +
    (s.target ? "「" + s.target + "」" : "") +
    (s.value ? " → " + s.value : "")
  );
}
</script>
<template>
  <div class="reviewList">
    <label v-if="locked" class="row"
      >审核范围
      <select
        aria-label="审核范围"
        :value="
          selected.find((s) => ['description', 'opening'].includes(s.target))
            ?.target || ''
        "
        @change="scriptVariant"
      >
        <option value="">公开审核与清理</option>
        <option value="description">公开审核 + 编辑简介再提审 + 清理</option>
        <option value="opening">公开审核 + 编辑开场白再提审 + 清理</option>
      </select></label
    >
    <div class="selectAll row">
      <label
        ><input
          type="checkbox"
          :checked="chosen.length === groups.length"
          :indeterminate="chosen.length > 0 && chosen.length < groups.length"
          @change="
            groups.forEach(
              (g) => (g.selected = ($event.target as HTMLInputElement).checked),
            )
          "
        />全选</label
      >
      <span>已选 {{ chosen.length }} / {{ groups.length }}</span>
      <button v-if="!locked" class="ghost" @click="add">
        <Plus :size="14" />添加用例
      </button>
    </div>
    <div class="group" v-for="(g, n) in groups" :key="n">
      <div class="row line">
        <input
          type="checkbox"
          v-model="g.selected"
          :aria-label="'选择 ' + g.name"
        />
        <button
          class="toggle"
          :aria-expanded="g.open"
          @click="g.open = !g.open"
        >
          <b>{{ g.name }}</b><small>{{ g.steps.length }} 步</small
          ><ChevronRight :size="15" />
        </button>
        <button
          v-if="!locked"
          class="ghost edit"
          @click="
            g.open = true;
            g.editing = !g.editing;
          "
        >
          <Pencil v-if="!g.editing" :size="13" />{{
            g.editing ? "收起编辑" : "编辑"
          }}
        </button>
      </div>
      <div v-if="g.open" class="inside">
        <ol v-if="!g.editing">
          <li v-for="(s, j) in g.steps" :key="j">
            <span>{{ platformName(s.site) }}</span>{{ describe(s) }}
          </li>
        </ol>
        <template v-else>
          <input aria-label="用例名称" v-model="g.name" maxlength="90" />
          <div v-for="(s, j) in g.steps" :key="j" class="step row">
            <span>{{ j + 1 }}</span>
            <select aria-label="站点" v-model="s.site">
              <option v-for="site in sites" :key="site" :value="site">
                {{ platformName(site) }}
              </option>
            </select>
            <select
              aria-label="动作"
              v-model="s.action"
              @change="
                s.target = '';
                s.value = '';
                delete s.scope;
              "
            >
              <option v-for="a in choices(s.site)" :key="a" :value="a">
                {{ actionTitle(s.site, a) }}
              </option>
            </select>
            <button @click="g.steps.splice(j, 1)">移除</button>
            <select
              v-if="s.action === 'scroll'"
              v-model="s.target"
              aria-label="滚动方向"
            >
              <option value="down">向下</option>
              <option value="up">向上</option>
            </select>
            <input
              v-else-if="!['open', 'reload', 'enter'].includes(s.action)"
              v-model="s.target"
              placeholder="页面上的精确文字"
              maxlength="180"
            />
            <input
              v-if="s.action === 'click' && !isMobile(s.site)"
              v-model="s.scope"
              placeholder="所在行或区域的文字（可选）"
              maxlength="120"
            />
            <input
              v-if="s.action === 'fill' || s.action === 'select'"
              v-model="s.value"
              :placeholder="s.action === 'select' ? '选项文字' : '填写内容'"
              maxlength="180"
            />
          </div>
          <button
            @click="
              g.steps.push({
                caseName: g.name,
                site: g.steps.at(-1)?.site || sites[0],
                action: 'see',
                target: '',
                value: '',
              })
            "
          >
            添加步骤
          </button>
        </template>
      </div>
    </div>
    <p v-if="problem" class="err" role="alert">{{ problem }}</p>
    <small v-if="locked"
      >创建、审核和清理必须一起执行。开始时会生成 1
      张头像，可能消耗宝石并短暂公开剧本。</small
    >
  </div>
</template>
<style scoped>
.reviewList {
  margin-top: 16px;
}
.selectAll {
  font-size: 13px;
  color: var(--m);
  min-height: 44px;
}
.selectAll label {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: #282e42;
}
.selectAll button {
  margin-left: auto;
  color: var(--p);
}
.group {
  border: 1px solid var(--l);
  border-radius: 10px;
  margin-bottom: 9px;
  overflow: hidden;
}
.line {
  padding: 0 12px;
  gap: 8px;
  flex-wrap: nowrap;
}
input[type="checkbox"] {
  margin: 0;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  cursor: pointer;
  accent-color: var(--p);
}
.toggle {
  flex: 1;
  min-width: 0;
  text-align: left;
  white-space: normal;
  border: 0;
  padding: 15px 0;
  min-height: 56px;
  gap: 6px;
}
.toggle b {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 550;
}
.toggle small,
.inside span {
  color: var(--m);
  white-space: nowrap;
}
.toggle[aria-expanded="true"] svg {
  transform: rotate(90deg);
}
.edit {
  padding: 5px;
  color: var(--p);
  font-size: 13px;
  gap: 4px;
}
.inside {
  background: #f8f9fc;
  padding: 12px 15px;
  border-top: 1px solid var(--l);
}
ol {
  margin: 0;
  padding-left: 22px;
}
li {
  padding: 5px 0;
  overflow-wrap: anywhere;
}
li span {
  margin-right: 8px;
  font-size: 12px;
}
.step {
  padding: 10px 0;
  flex-wrap: wrap;
}
.inside input {
  width: 100%;
}
@media (max-width: 440px) {
  .line {
    padding: 0 8px;
    gap: 6px;
  }
  .edit svg {
    display: none;
  }
}
</style>
