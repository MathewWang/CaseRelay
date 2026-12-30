<script setup lang="ts">
import { computed, ref } from "vue";
import { Play, RefreshCw } from "lucide-vue-next";
import type { Routine, Task } from "./client";
import { stamp } from "../workspace";
const props = defineProps<{
  items: Routine[];
  tasks: Task[];
  labels: Record<string, string>;
  busy: boolean;
}>();
defineEmits<{
  trigger: [id: string, refresh: boolean];
  show: [task: Task];
  manage: [];
}>();
const query = ref("");
const results = computed(() => {
  const latest = new Map<string, Task>();
  for (const t of props.tasks)
    if (t.routineId && !latest.has(t.routineId)) latest.set(t.routineId, t);
  return props.items
    .filter((r) =>
      [r.title, r.project, r.goal]
        .join(" ")
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
    )
    .map((r) => ({ r, last: latest.get(r.id) }))
    .sort((a, b) => (b.last?.created || 0) - (a.last?.created || 0));
});
</script>
<template>
  <div class="shelf">
    <div class="row tools">
      <b>我的固定任务 · {{ items.length }}</b
      ><span class="grow" /><input
        type="search"
        placeholder="搜索任务、项目或目标"
        v-model="query"
      /><button @click="$emit('manage')">管理</button>
    </div>
    <div class="list">
      <div class="row entry" v-for="{ r, last } in results" :key="r.id">
        <div class="grow">
          <strong>{{ r.title }}</strong
          ><small
            >{{ r.project }} ·
            {{
              r.sites.map((s) => (s === "web" ? "Web" : "运营后台")).join(" + ")
            }}
            ·
            {{
              r.generated
                ? "用例更新于 " + stamp(r.generated)
                : "有用例时默认复用"
            }}</small
          >
        </div>
        <button v-if="last" class="ghost recent" @click="$emit('show', last)">
          最近 · {{ labels[last.status] }}
        </button>
        <div class="row">
          <button
            :disabled="busy"
            @click="$emit('trigger', r.id, true)"
            title="重新生成方案，确认后执行"
          >
            <RefreshCw :size="14" />刷新用例
          </button>
          <button
            class="primary"
            :disabled="busy"
            @click="$emit('trigger', r.id, false)"
          >
            <Play :size="14" />手动触发
          </button>
        </div>
      </div>
      <p v-if="!results.length">没有匹配的固定任务</p>
    </div>
  </div>
</template>
<style scoped>
.shelf {
  margin: 18px 0;
  padding: 14px 20px 4px;
  border: 1px solid var(--l);
  border-radius: 14px;
  background: white;
}
.tools,
.entry {
  flex-wrap: wrap;
}
.tools input {
  width: min(240px, 100%);
  min-width: 0;
}
.tools {
  padding-bottom: 12px;
}
.entry {
  border-top: 1px solid var(--l);
  padding: 12px 0;
}
.entry .grow {
  min-width: 160px;
  overflow-wrap: anywhere;
}
small {
  display: block;
  margin-top: 5px;
  color: var(--m);
}
.recent {
  color: var(--p);
}
.list {
  max-height: 270px;
  overflow: auto;
}
</style>
