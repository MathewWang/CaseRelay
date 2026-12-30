<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Play,
  RefreshCw,
  Pin,
  ChevronRight,
  Plus,
  Search,
} from "lucide-vue-next";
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
  manage: [create: boolean];
}>();
const query = ref("");
const searching = ref(false);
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
      <h2>我的固定任务</h2>
      <span class="total">{{ items.length }}</span
      ><span class="grow" />
      <input
        v-if="searching"
        type="search"
        v-model="query"
        placeholder="搜索固定任务"
        aria-label="搜索固定任务"
      />
      <button
        v-if="items.length"
        title="搜索固定任务"
        :aria-pressed="searching"
        @click="
          searching = !searching;
          query = '';
        "
      >
        <Search :size="16" />
      </button>
      <button @click="$emit('manage', false)">
        管理固定任务<ChevronRight :size="16" />
      </button>
    </div>
    <div class="list">
      <div class="entry row" v-for="{ r, last } in results" :key="r.id">
        <div class="grow">
          <div class="row headline">
            <Pin :size="17" /><strong>{{ r.title }}</strong>
            <button
              v-if="last"
              class="pill recent"
              :class="last.status"
              @click="$emit('show', last)"
            >
              最近 · {{ labels[last.status] }}
            </button>
          </div>
          <div class="row info">
            <code>{{ r.project }}</code
            ><span
              >·
              {{
                r.sites
                  .map((s) => (s === "web" ? "Web" : "运营后台"))
                  .join(" + ")
              }}
              · 有用例时默认复用</span
            >
          </div>
        </div>
        <div class="row actions">
          <button
            :disabled="busy"
            @click="$emit('trigger', r.id, true)"
            title="重新生成方案，确认后执行"
          >
            <RefreshCw :size="16" />刷新用例
          </button>
          <button
            class="start"
            :disabled="busy"
            @click="$emit('trigger', r.id, false)"
            :title="
              r.generated
                ? '用例更新于 ' + stamp(r.generated)
                : '生成或复用已有用例'
            "
          >
            <Play :size="15" fill="currentColor" />手动触发
          </button>
        </div>
      </div>
      <p v-if="query && !results.length">没有匹配的固定任务</p>
      <button class="add" @click="$emit('manage', true)">
        <Plus :size="17" />固定常用测试任务
      </button>
    </div>
  </div>
</template>
<style scoped>
.shelf {
  margin-bottom: 28px;
}
.tools {
  margin-bottom: 16px;
  flex-wrap: wrap;
}
h2 {
  font-size: 18px;
}
.total {
  display: grid;
  place-items: center;
  min-width: 25px;
  height: 25px;
  border-radius: 20px;
  background: #edeef3;
  color: #52596c;
  font-size: 13px;
  padding-inline: 7px;
}
.tools button {
  padding: 3px 0;
  background: none;
  border: 0;
  color: #72798a;
  gap: 6px;
}
.tools button:hover,
.tools button[aria-pressed="true"] {
  color: var(--p);
}
.tools input {
  font-size: 13px;
  padding: 5px 10px;
}
.list {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  max-height: 335px;
  overflow: auto;
}
.entry,
.add {
  border-radius: 11px;
  min-height: 98px;
}
.entry {
  position: relative;
  overflow: hidden;
  grid-column: span 2;
  background: white;
  border: 1px solid var(--l);
  box-shadow: 0 1px 3px #202a440c;
  padding: 17px 20px 17px 23px;
  gap: 16px;
}
.entry:before {
  content: "";
  width: 5px;
  background: var(--p);
  position: absolute;
  inset: 0 auto 0 0;
}
.entry .grow {
  min-width: 0;
  overflow-wrap: anywhere;
}
.headline,
.info {
  flex-wrap: wrap;
  gap: 6px 10px;
}
.headline svg {
  color: #596073;
}
strong {
  font-size: 16px;
}
.recent {
  padding: 3px 10px;
  border: none;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 550;
}
.recent:hover {
  filter: brightness(0.95);
}
.info {
  margin: 6px 0 0 27px;
  color: #626a7b;
  font-size: 13px;
}
code {
  font:
    13px ui-monospace,
    monospace;
  background: #f6f6fa;
  color: #40475a;
  padding: 4px 8px;
  border-radius: 5px;
}
.actions {
  gap: 13px;
}
.actions button {
  font-weight: 550;
  padding: 8px 14px;
}
.start {
  background: #f1efff;
  color: var(--p);
  border-color: transparent;
}
.start:hover {
  background: #e6e1ff;
}
.add {
  background: transparent;
  border: 1.5px dashed #c8cbd7;
  color: #757e93;
  font-size: 15px;
}
.add:only-child {
  grid-column: 1/-1;
  min-height: 68px;
}
.add:hover {
  color: var(--p);
  background: #f4f2ff;
  border-color: var(--p);
}
.list p {
  grid-column: span 2;
  align-self: center;
}
@media (min-width: 981px) {
  .entry:nth-last-child(n + 3),
  .entry:nth-child(n + 2) {
    grid-column: 1/-1;
  }
  .entry:has(+ .add):not(:first-child) {
    grid-column: span 2;
  }
}
@media (max-width: 980px) {
  .list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .add {
    min-height: 54px;
  }
  .entry {
    flex-wrap: wrap;
    flex-shrink: 0;
  }
  .tools input {
    order: 4;
    width: 100%;
  }
}
@media (max-width: 700px) {
  .tools {
    gap: 6px;
    margin-bottom: 10px;
  }
  .tools button {
    font-size: 13px;
  }
  h2 {
    font-size: 16px;
  }
  .entry {
    padding: 14px 14px 14px 18px;
  }
  .info {
    margin-left: 0;
  }
  .actions {
    width: 100%;
    gap: 8px;
  }
  .actions button {
    flex: 1;
    padding: 7px 8px;
  }
  .shelf {
    margin-bottom: 18px;
  }
  .list {
    max-height: 425px;
  }
}
</style>
