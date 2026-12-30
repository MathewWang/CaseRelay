<script setup lang="ts">
import { computed } from "vue";
import type { CaseStep } from "./client";
const props = defineProps<{ sites: string[]; blind?: boolean }>();
const steps = defineModel<CaseStep[]>({ required: true });
const actions: Record<string, string> = {
  open: "打开站点",
  reload: "刷新",
  see: "验证可见",
  click: "点击",
  fill: "填写",
  enter: "回车",
  absent: "验证消失",
  menu: "进入菜单",
};
const groups = computed(() => {
  const list: { name: string; start: number; items: CaseStep[] }[] = [];
  steps.value.forEach((s, i) => {
    if (list.at(-1)?.name !== s.caseName)
      list.push({ name: s.caseName, start: i, items: [] });
    list.at(-1)!.items.push(s);
  });
  return list;
});
function add() {
  let n = groups.value.length + 1;
  while (steps.value.some((s) => s.caseName === "补充用例 " + n)) n++;
  for (const action of ["open", "see"])
    steps.value.push({
      caseName: "补充用例 " + n,
      site: props.sites[0],
      action,
      target: "",
      value: "",
    });
}
</script>
<template>
  <p>每条用例从打开站点开始，至少包含一次可见文字验证。</p>
  <article v-for="group in groups" :key="group.start">
    <div class="row">
      <input
        :value="group.name"
        aria-label="用例名称"
        maxlength="90"
        @change="
          (e) =>
            group.items.forEach(
              (s) =>
                (s.caseName =
                  (e.target as HTMLInputElement).value.trim() || group.name),
            )
        "
      />
      <button @click="steps.splice(group.start, group.items.length)">
        删除用例
      </button>
    </div>
    <div class="row step" v-for="(s, j) in group.items" :key="j">
      <select v-model="s.site" aria-label="站点">
        <option v-for="site in sites" :key="site" :value="site">
          {{ site === "web" ? "Web" : "运营后台" }}
        </option>
      </select>
      <select
        v-model="s.action"
        aria-label="动作"
        @change="
          s.target = '';
          s.value = '';
        "
      >
        <option
          v-for="a in blind ? ['open', 'see', 'reload'] : Object.keys(actions)"
          :key="a"
          :value="a"
        >
          {{ actions[a] }}
        </option>
      </select>
      <button @click="steps.splice(group.start + j, 1)">移除</button>
      <input
        v-if="!['open', 'reload', 'enter'].includes(s.action)"
        v-model="s.target"
        placeholder="页面上的精确文字"
        maxlength="180"
      />
      <input
        v-if="s.action === 'fill'"
        v-model="s.value"
        placeholder="填写内容"
        maxlength="180"
      />
    </div>
    <button
      :disabled="steps.length >= 48"
      @click="
        steps.splice(group.start + group.items.length, 0, {
          caseName: group.name,
          site: group.items.at(-1)!.site,
          action: 'see',
          target: '',
          value: '',
        })
      "
    >
      添加步骤
    </button>
  </article>
  <button :disabled="steps.length > 46" @click="add">添加用例</button>
</template>
<style scoped>
article {
  border: 1px solid var(--l);
  padding: 12px;
  margin: 10px 0;
  border-radius: 10px;
}
.step {
  padding: 10px 0;
  border-top: 1px solid var(--l);
  margin-top: 10px;
}
.row input[aria-label] {
  flex: 1;
  min-width: 140px;
}
</style>
