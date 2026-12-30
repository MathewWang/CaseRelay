<script setup lang="ts">
import { computed } from "vue";
import type { Run, Group } from "../types";
import { detail, stamp, state } from "../workspace";
import { caseStatus } from "./summary";
import Evidence from "./Evidence.vue";
import Badge from "../shared/Badge.vue";
const props = defineProps<{ run: Run; group: Group; index: number }>();
defineEmits(["retry"]);
const last = computed(() => props.group.attempts?.at(-1));
const child = computed(() =>
  state.value.runs.find(
    (x) => x.parentId === props.run.id && x.caseStart === props.group.start,
  ),
);
</script>
<template>
  <div :id="'case-' + group.start" class="caseBlock">
    <div class="row between">
      <h3 style="flex: 1; margin: 15px 0 6px">
        {{ index + 1 }}. {{ group.name }}
      </h3>
      <button v-if="run.end" @click="$emit('retry')">重测</button>
    </div>
    <small
      :style="{
        color:
          group.status === 'failed'
            ? '#bf3652'
            : group.status === 'passed'
              ? '#09805a'
              : '#926318',
      }"
      >{{ caseStatus(group)
      }}{{ group.reason ? " · " + group.reason : "" }}</small
    >
    <button v-if="child" class="ghost" @click="detail(child.id)">
      最近重测 · {{ stamp(child.id) }} <Badge :run="child" />
    </button>
    <details v-for="a in group.attempts?.slice(0, -1)" :key="a.number">
      <summary>
        第 {{ a.number }} 次 ·
        {{ a.status === "blocked" ? "前置失败" : "失败" }} · 查看证据
      </summary>
      <Evidence
        v-for="(x, i) in [...a.setup, ...a.results]"
        :key="i"
        :entry="x"
        :label="x.label"
      />
    </details>
    <details v-if="last?.setup.length" :open="last.setup.some((a) => !a.ok)">
      <summary>前置操作 · {{ last.setup.length }} 步</summary>
      <Evidence
        v-for="(x, i) in last.setup"
        :key="i"
        :entry="x"
        :label="x.label"
      />
    </details>
    <Evidence
      v-for="(c, j) in run.plan.slice(group.start, group.end)"
      :key="j"
      :entry="last?.results[j] || run.results[group.start + j]"
      :label="c.site + ' · ' + c.label"
    />
  </div>
</template>
