<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { Bot, X, Send, RefreshCw } from "lucide-vue-next";
import { team, wake, type Task } from "./client";
import { editScene, scriptRecipe } from "../../../src/domain/script-recipe.js";
import { stamp } from "../workspace";
type Message = {
  id: string;
  at: number;
  role: string;
  text: string;
  agent?: string;
  pending?: boolean;
  taskId?: string;
  index?: number;
};
const props = defineProps<{ task: Task; owner: boolean; focus?: number }>();
const emit = defineEmits<{ close: []; changed: []; open: [id: string] }>();
const messages = ref<Message[]>([]),
  input = ref(""),
  mode = ref("ask"),
  index = ref(props.focus ?? -1),
  busy = ref(false),
  error = ref(""),
  list = ref<HTMLElement>(),
  notice = ref(""),
  ready = ref(false);
const items = computed(() =>
  (props.task.report?.pending || [])
    .map((i, n) => ({ ...i, n }))
    .filter(
      (i) =>
        (props.task.dataPlan !== scriptRecipe || editScene(props.task, i)) &&
        !i.active &&
        !["skipped", "passed", "failed"].includes(i.result || ""),
    ),
);
const actions = computed(() => {
  const t = props.task;
  const a = [
    { id: "ask", name: "提问", hint: "向本机 Agent 提问，不会改变任务。" },
  ];
  if (
    items.value.length &&
    !t.parentId &&
    (!t.dataPlan || t.dataPlan === scriptRecipe) &&
    ["partial", "blocked", "failed", "completed"].includes(t.status)
  )
    a.push({
      id: "supplement",
      name: "补测",
      hint: t.dataPlan
        ? "仅新建独立剧本，可指定修改简介或开场白。确认并手动开始后将生成一张头像并短暂公开。"
        : "只生成所选用例，仍需确认并手动开始。",
    });
  if (
    ["queued", "planning", "review"].includes(t.status) &&
    !t.dataPlan &&
    !t.sourceId &&
    !t.reuseId &&
    !t.scenarios?.length
  )
    a.push({
      id: "revisePlan",
      name: "调整用例",
      hint: "重新生成方案，替换当前未确认的草稿。",
    });
  if (
    !t.parentId &&
    t.status === "running" &&
    t.liveCase &&
    !t.dataPlan &&
    !t.skipCase
  )
    a.push({
      id: "skipLive",
      name: "跳过当前用例",
      hint:
        "只在安全的步骤间停止，已执行操作不会撤销。当前用例 · " + t.liveCase,
    });
  if (t.routineId && t.revision && !t.dataPlan)
    a.push({
      id: "remember",
      name: "保存为固定规则",
      hint: "追加到固定任务目标，旧方案将停用，下次需重新生成并确认。",
    });
  return a;
});
const action = computed(() => actions.value.find((x) => x.id === mode.value));
watch(
  () => props.focus,
  (v) => {
    if (v !== undefined) {
      index.value = v;
      mode.value =
        items.value.some((i) => i.n === v) &&
        actions.value.some((x) => x.id === "supplement")
          ? "supplement"
          : "ask";
    }
  },
  { immediate: true },
);
watch(mode, () => {
  notice.value = "";
  if (!items.value.some((x) => x.n === index.value))
    index.value = items.value[0]?.n ?? -1;
});
const waiting = computed(() => messages.value.some((m) => m.pending));
let timer: number,
  version = 0;
async function load(force = false) {
  const v = ++version;
  const before = list.value,
    stick =
      force ||
      !before ||
      before.scrollHeight - before.scrollTop - before.clientHeight < 72;
  try {
    const rows = await team<Message[]>("messages", { id: props.task.id });
    if (v !== version) return;
    messages.value = rows;
    ready.value = true;
    await nextTick();
    if (stick && list.value) list.value.scrollTop = list.value.scrollHeight;
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onMounted(() => {
  void load(true);
  timer = window.setInterval(() => {
    if (
      !document.hidden &&
      (waiting.value ||
        props.task.followUp ||
        ["planning", "queued", "approved", "running"].includes(
          props.task.status,
        ))
    )
      void load();
  }, 4000);
});
onUnmounted(() => {
  clearInterval(timer);
  version++;
});
watch(
  () => [props.task.status, props.task.progress, props.task.followUp],
  () => load(),
);
async function submit() {
  const text = input.value.trim(),
    current = mode.value;
  if (
    !text ||
    busy.value ||
    !action.value ||
    !props.owner ||
    (current === "ask" && waiting.value)
  )
    return;
  busy.value = true;
  error.value = notice.value = "";
  try {
    const id = props.task.id;
    if (
      current === "supplement" &&
      !items.value.some((i) => i.n === index.value)
    )
      throw Error("请重新选择待处理项");
    await team(current, {
      id,
      text,
      note: text,
      index: index.value,
      focus: props.focus,
      liveCase: props.task.liveCase,
    });
    input.value = "";
    mode.value = "ask";
    await wake();
    await load(true);
    emit("changed");
    if (current !== "ask")
      notice.value =
        current === "supplement"
          ? "补测已提交，请在任务详情确认用例。"
          : current === "skipLive"
            ? "已请求跳过，请查看后续执行结果。"
            : current === "remember"
              ? "规则已保存。"
              : "正在重新生成方案。";
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div role="complementary" class="chat" aria-label="Agent 对话">
    <div class="bar">
      <Bot :size="20" /><b>Agent 对话</b><span>团队可见</span
      ><button
        title="刷新对话"
        @click="
          error = '';
          load(true);
        "
      >
        <RefreshCw :size="15" /></button
      ><button title="关闭对话" @click="emit('close')"><X :size="18" /></button>
    </div>
    <div class="log" ref="list" aria-live="polite">
      <section class="context">
        <b>{{ task.title }}</b>
        <p>{{ task.progress }}</p>
        <template v-if="focus !== undefined"
          ><b>{{ task.report?.pending?.[focus]?.name }}</b>
          <p>{{ task.report?.pending?.[focus]?.needs }}</p></template
        >
        <details v-if="task.report?.summary || task.report?.cases?.length">
          <summary>查看已有报告</summary>
          {{ task.report?.summary }}
          <p v-for="c in task.report?.cases" :key="c.name">
            {{ c.name }} · {{ c.reason || c.status }}
          </p>
        </details>
      </section>
      <small v-if="ready && !messages.length"
        >暂无对话。旧任务可根据已有报告提问。</small
      >
      <article
        v-for="m in messages"
        :key="m.id"
        :class="[m.role, { focus: focus !== undefined && focus === m.index }]"
      >
        <small
          >{{
            m.role === "user"
              ? "发起人"
              : m.role === "agent"
                ? m.agent || "Agent"
                : "任务进度"
          }}
          · {{ stamp(m.at) }}</small
        >
        <p>{{ m.text }}</p>
        <small v-if="m.pending">等待本机 Agent 回复，请保持设备在线…</small>
        <button
          v-if="m.taskId && m.taskId !== task.id"
          class="link"
          @click="emit('open', m.taskId)"
        >
          查看关联记录 ›
        </button>
      </article>
    </div>
    <div v-if="error" role="alert">{{ error }}</div>
    <div v-if="notice" class="notice">{{ notice }}</div>
    <form v-if="owner" @submit.prevent="submit">
      <div class="modes">
        <button
          v-for="a in actions"
          :key="a.id"
          type="button"
          :class="{ chosen: mode === a.id }"
          @click="mode = a.id"
        >
          {{ a.name }}
        </button>
      </div>
      <select
        v-if="mode === 'supplement'"
        aria-label="补测用例"
        v-model="index"
      >
        <option v-for="i in items" :value="i.n" :key="i.n">{{ i.name }}</option>
      </select>
      <small>{{ action?.hint || "状态已更新，请重新选择操作。" }}</small>
      <textarea
        rows="3"
        v-model="input"
        :maxlength="mode === 'ask' ? 600 : 180"
        :placeholder="
          mode === 'ask'
            ? '例如，哪一步没跑完？我该怎么处理？'
            : '输入要求或原因…'
        "
        @keydown.meta.enter.prevent="submit"
        @keydown.ctrl.enter.prevent="submit"
      ></textarea>
      <div class="send">
        <small>发给本机 Agent，请勿填写敏感信息</small
        ><button
          class="primary"
          :disabled="
            busy || !action || !input.trim() || (mode === 'ask' && waiting)
          "
        >
          <Send :size="14" />{{
            mode === "ask"
              ? "发送"
              : mode === "supplement"
                ? "生成补测用例"
                : action?.name
          }}
        </button>
      </div>
    </form>
  </div>
</template>
<style scoped>
.chat {
  position: absolute;
  right: 0;
  top: 0;
  height: 100%;
  width: min(415px, 100%);
  background: white;
  box-shadow: -8px 0 28px #23254b0c;
  border-left: 1px solid var(--l);
  display: flex;
  flex-direction: column;
  z-index: 2;
}
.bar,
.modes,
.send {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bar {
  padding: 16px 18px;
  border-bottom: 1px solid var(--l);
  color: var(--p);
}
.bar b {
  font-size: 16px;
  color: #171b2e;
}
.bar span {
  margin-right: auto;
}
.bar button,
.modes button,
.link {
  padding: 6px 9px;
  min-height: 30px;
  height: auto;
  background: transparent;
  border: none;
  color: #626a83;
}
.bar span,
small {
  font-size: 12px;
  color: #717991;
  line-height: 1.5;
}
.log {
  overflow: auto;
  flex: 1;
  padding: 18px;
  background: #fafafe;
}
.context,
article p {
  padding: 12px 14px;
  border-radius: 12px;
  background: white;
  border: 1px solid #e8eaf4;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 4px 0;
}
.context {
  margin-bottom: 18px;
}
.context p {
  margin: 6px 0;
  color: #605c95;
}
summary {
  cursor: pointer;
  color: var(--p);
}
article {
  max-width: 92%;
  margin: 14px 0;
}
.user {
  margin-left: auto;
  text-align: right;
}
.user p {
  background: #6350ea;
  color: white;
  text-align: left;
}
.system p {
  background: #eef0fa;
  color: #454e70;
  font-size: 13px;
}
.focus p {
  outline: 1px solid var(--p);
}
form {
  padding: 14px 16px;
  border-top: 1px solid var(--l);
}
.modes {
  flex-wrap: wrap;
  gap: 3px;
  margin-bottom: 9px;
}
.modes button {
  font-size: 12px;
}
.chosen,
.link {
  background: #f0edff !important;
  color: var(--p) !important;
}
textarea,
select {
  width: 100%;
  margin: 7px 0;
}
.send {
  justify-content: space-between;
}
[role="alert"],
.notice {
  padding: 10px 16px;
  color: #b53040;
}
.notice {
  color: #167654;
}
</style>
