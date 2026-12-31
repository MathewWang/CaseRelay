<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from "vue";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-vue-next";
import type { Routine, Task } from "./client";
import ExecutionHistory from "./ExecutionHistory.vue";
import { stamp } from "../workspace";
import { state } from "./execution";
import RoutineActions from "./RoutineActions.vue";
const history = ref<Routine>();
const props = defineProps<{
  items: Routine[];
  plans: Task[];
  tasks: Task[];
  labels: Record<string, string>;
  busy: boolean;
}>();
defineEmits<{
  trigger: [action: string, id: string];
  show: [task: Task];
  manage: [create: boolean];
}>();
const query = ref("");
const searching = ref(false);
const results = computed(() => {
  const latest = new Map<string, Task>();
  for (const t of props.tasks)
    if (
      t.routineId &&
      !props.plans.some((p) => p.id === t.id) &&
      !latest.has(t.routineId)
    )
      latest.set(t.routineId, t);
  return props.items
    .filter((r) =>
      [r.title, r.project, r.goal]
        .join(" ")
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
    )
    .map((r) => ({
      r,
      last: latest.get(r.id),
      plan: props.plans.find((p) => p.routineId === r.id),
    }))
    .sort((a, b) => (b.last?.created || 0) - (a.last?.created || 0));
});
const track = ref<HTMLElement>();
const prev = ref(false),
  next = ref(false);
function measure() {
  const el = track.value;
  if (!el) return;
  prev.value = el.scrollLeft > 1;
  next.value = el.scrollWidth - el.clientWidth - el.scrollLeft > 1;
}
function move(direction: number) {
  const el = track.value;
  if (!el) return;
  const step =
    (el.children[1] as HTMLElement)?.offsetLeft -
    (el.children[0] as HTMLElement)?.offsetLeft;
  el.scrollBy({
    left: direction * (step || el.clientWidth),
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}
let observer: ResizeObserver;
onMounted(() => {
  observer = new ResizeObserver(measure);
  observer.observe(track.value!);
  measure();
});
onUnmounted(() => observer.disconnect());
watch(
  () => results.value.map((x) => x.r.id).join(","),
  () => {
    track.value?.scrollTo(0, 0);
    measure();
  },
  { flush: "post" },
);
</script>
<template>
  <div class="shelf">
    <ExecutionHistory
      v-if="history"
      :routine="history"
      :labels="labels"
      @close="history = undefined"
      @show="
        (t) => {
          history = undefined;
          $emit('show', t);
        }
      "
    />
    <div class="row tools">
      <h2>我的固定任务</h2>
      <span class="total">{{ items.length }}</span><span class="grow" />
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

      <button
        class="add"
        aria-label="固定常用测试任务"
        @click="$emit('manage', true)"
      >
        <Plus :size="16" />固定
      </button>
      <button aria-label="管理固定任务" @click="$emit('manage', false)">
        管理<ChevronRight :size="16" />
      </button>
    </div>
    <div class="rail">
      <div
        class="list"
        ref="track"
        @scroll="measure"
        @keydown.left.prevent="move(-1)"
        @keydown.right.prevent="move(1)"
      >
        <div class="entry row" v-for="{ r, last, plan } in results" :key="r.id">
          <div class="grow">
            <button
              v-if="r.confirmedId"
              class="title"
              :title="last ? '查看最近执行' : '查看已确认用例'"
              @click="
                last
                  ? $emit('show', last)
                  : $emit('trigger', 'detail', r.confirmedId)
              "
            >
              {{ r.title }}
            </button>
            <strong v-else :title="r.title">{{ r.title }}</strong>
            <div class="row info">
              <button
                v-if="last"
                class="pill recent"
                :class="last.followUp || last.status"
                @click="$emit('show', last)"
              >
                {{ state(last, labels) }}
              </button>
              <button
                v-else-if="plan"
                class="pill recent"
                :class="plan.status"
                @click="$emit('show', plan)"
              >
                方案 · {{ labels[plan.status] }}
              </button>
              <span
                v-else
                class="pill recent"
                :class="
                  r.draftId
                    ? 'review'
                    : r.confirmedId
                      ? 'confirmed'
                      : 'cancelled'
                "
                >{{
                  r.draftId
                    ? "待确认"
                    : r.confirmedId
                      ? "已确认"
                      : r.reuseId
                        ? "可复用"
                        : "未生成"
                }}</span
              >
              <span v-if="last">最近 {{ stamp(last.created) }}</span
              ><button
                v-if="
                  last &&
                  plan?.status === 'blocked' &&
                  plan.created > last.created
                "
                class="history"
                @click="$emit('show', plan)"
              >
                查看方案异常</button
              ><button
                v-if="r.confirmedId"
                class="history"
                @click="$emit('trigger', 'cases', r.confirmedId)"
              >
                维护用例</button
              ><button class="history" @click="history = r">执行历史</button>
            </div>
          </div>
          <RoutineActions
            compact
            :routine="r"
            :tasks="tasks"
            :busy="busy"
            @action="(action, id) => $emit('trigger', action, id)"
          />
        </div>
      </div>
      <button
        v-if="prev"
        class="arrow left"
        aria-label="上一个固定任务"
        @click="move(-1)"
      >
        <ChevronLeft :size="18" />
      </button>
      <button
        v-if="next"
        class="arrow right"
        aria-label="下一个固定任务"
        @click="move(1)"
      >
        <ChevronRight :size="18" />
      </button>
    </div>
    <p v-if="query && !results.length">没有匹配的固定任务</p>
    <button
      v-if="!items.length"
      class="emptyShelf"
      @click="$emit('manage', true)"
    >
      <Plus :size="16" />固定常用测试任务
    </button>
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

.rail,
.list {
  position: relative;
}
.list {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: calc((100% - 114px) / 3);
  gap: 18px;
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scrollbar-width: none;
  padding-block: 2px;
}
.entry,
.emptyShelf {
  min-height: 98px;
  border: 1px solid var(--l);
  box-shadow: 0 1px 3px #202a440c;
  border-radius: 11px;
  background: white;
  padding: 16px 19px;
  scroll-snap-align: start;
}
.emptyShelf {
  width: 100%;
  min-height: 64px;
  background: transparent;
  border: 1px dashed #c8cbd7;
  color: #72798a;
}
.entry .grow {
  min-width: 0;
}
.title,
strong,
.projectName {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.title,
strong {
  font-size: 16px;
  font-weight: 650;
  background: none;
  padding: 0;
  border: none;
  max-width: 100%;
  text-align: left;
}
.title:hover {
  color: var(--p);
}
.history {
  background: none;
  border: 0;
  padding: 2px;
  color: var(--p);
  font-size: 13px;
  height: auto;
}
.info {
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: 13px;
  color: #626a7b;
  gap: 6px;
  white-space: nowrap;
}
.recent {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 550;
  padding: 4px 9px;
  font-size: 12px;
  border: none;
  border-radius: 20px;
}
.recent:before {
  content: "";
  width: 7px;
  height: 7px;
  background: currentColor;
  border-radius: 100%;
}
button.recent:hover {
  filter: brightness(0.94);
}
.arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  border-radius: 50%;
  width: 38px;
  height: 38px;
  padding: 0;
  color: #52596c;
  box-shadow: 0 2px 9px #161a301a;
}
.left {
  left: 3px;
}
.right {
  right: 3px;
}
@media (max-width: 1399px) {
  .list {
    grid-auto-columns: calc((100% - 88px) / 2);
  }
}
@media (max-width: 940px) {
  .list {
    grid-auto-columns: min(90%, 485px);
    gap: 12px;
  }
  .tools input {
    order: 4;
    width: 100%;
  }
}
@media (max-width: 540px) {
  .tools {
    gap: 6px;
    margin-bottom: 10px;
  }
  .tools button {
    font-size: 13px;
    gap: 2px;
  }
  h2 {
    font-size: 16px;
  }
  .entry {
    padding: 12px;
    min-height: 86px;
    gap: 6px;
  }
  .info {
    font-size: 12px;
    gap: 4px;
  }
  .title,
  strong {
    font-size: 14px;
  }
  .shelf {
    margin-bottom: 18px;
  }
  .arrow {
    width: 28px;
    height: 28px;
  }
  .left {
    left: -10px;
  }
  .right {
    right: -8px;
  }
  .recent {
    padding: 3px 6px;
  }
  .list:has(.entry:only-child) {
    grid-auto-columns: 100%;
  }
}
</style>
