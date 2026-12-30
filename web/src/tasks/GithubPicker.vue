<script setup lang="ts">
import { onMounted, ref } from "vue";
import { api } from "../api";
import { note, state, startOptions } from "../workspace";
import type { Draft } from "./draft";
const d = defineModel<Draft>({ required: true });
const number = ref(""),
  busy = ref(false);
function toggle(t: string, on: boolean) {
  const draft = d.value;
  if (
    on &&
    draft.mode === "pr" &&
    draft.selected.length >= 5 &&
    !draft.selected.includes(t)
  )
    return note("每次最多选 5 个 PR");
  draft.selected = on
    ? [...new Set([...draft.selected, t])]
    : draft.selected.filter((x) => x !== t);
  const n = draft.selected.length;
  if (!draft.customTitle)
    draft.title = n
      ? draft.selected[0] + (n > 1 ? " 等 " + n + " 项" : "")
      : "固定站点回归";
}
async function load(mode: Draft["mode"], number?: number) {
  if (number !== undefined && (!Number.isSafeInteger(number) || number < 1))
    return note("请填写 PR 编号");
  busy.value = true;
  try {
    const data = await api("github", { mode, number });
    if (d.value.mode !== mode) d.value.selected = [];
    d.value.mode = mode;
    d.value.data[mode] = [...new Set([...data, ...d.value.selected])];
    if (!data.length) return note("未找到记录");
    if (number) toggle(data[0], true);
  } finally {
    busy.value = false;
  }
}
onMounted(async () => {
  const pr = startOptions.value.pr;
  if (pr) {
    startOptions.value.pr = undefined;
    await load("pr", pr);
  }
});
</script>
<template>
  <div id="ghArea" :inert="busy">
    <h3>{{ state.env.repo }} · 已选 {{ d.selected.length }} 项</h3>
    <div class="row">
      <button @click="load('pr')">读取 PR</button
      ><button @click="load('tag')">读取 Tag</button
      ><input
        id="prNumber"
        v-model="number"
        style="width: 115px; margin: 0"
        placeholder="PR 编号"
        inputmode="numeric"
      /><button @click="load('pr', Number(number.replace('#', '')))">
        添加 PR
      </button>
    </div>
    <div style="max-height: 195px; overflow: auto">
      <label v-for="t in d.data[d.mode]" :key="t"
        ><input
          type="checkbox"
          :checked="d.selected.includes(t)"
          @change="
            toggle(t, ($event.target as HTMLInputElement).checked);
            ($event.target as HTMLInputElement).checked =
              d.selected.includes(t);
          "
        />
        {{ t }}</label
      >
    </div>
    <small
      >{{
        d.mode === "tag"
          ? "Tag 仅标注范围，请补充测试目标。"
          : "生成方案时将读取所选 PR 的代码 Diff，最多 5 个。"
      }}
      不会触发部署。</small
    >
  </div>
</template>
