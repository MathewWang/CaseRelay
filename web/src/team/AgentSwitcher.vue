<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import { Check, CodeXml, Orbit, RefreshCw } from "lucide-vue-next";
import { attached, local, localCall, type Project } from "./client";

const props = defineProps<{
  device: string;
  projectId: string;
  name: string;
}>();
const emit = defineEmits<{ switching: [value: boolean] }>();
type Kind = NonNullable<Project["agentKind"]>;
type Probe = { ok: boolean; version: string };
const kinds = ["codex", "antigravity"] as const;
const names = { codex: "Codex", antigravity: "Antigravity" };
const current = ref<Kind>();
const probes = ref<Partial<Record<Kind, Probe>>>({});
const switching = ref<Kind>();
const error = ref("");
const notice = ref("");
const identity = { device: props.device, projectId: props.projectId };
let alive = true;
onBeforeUnmount(() => {
  alive = false;
  emit("switching", false);
});
async function check(kind: Kind) {
  delete probes.value[kind];
  try {
    probes.value[kind] = await localCall<Probe>("agent-status", {
      ...identity,
      kind,
    });
  } catch (e) {
    probes.value[kind] = { ok: false, version: (e as Error).message };
  }
}
async function load() {
  error.value = "";
  try {
    const project = await localCall<Project>("team/project", identity);
    if (!alive) return;
    if (
      project.id !== props.projectId ||
      !project.linked?.includes(props.projectId)
    )
      throw Error("请在当前项目关联的电脑上切换 Agent。");
    if (!project.canSwitchAgent || !project.agentKind)
      throw Error(
        "请更新并重启本机 Runner，或在「项目设置与登录」中修改 Agent。",
      );
    current.value = project.agentKind;
    for (const kind of kinds) void check(kind);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
onMounted(load);
async function select(kind: Kind) {
  if (switching.value || kind === current.value || !probes.value[kind]?.ok)
    return;
  error.value = notice.value = "";
  switching.value = kind;
  emit("switching", true);
  try {
    const saved = await localCall<Project>("team/setup", {
      ...identity,
      kind,
      agentOnly: true,
    });
    if (saved.id !== props.projectId || saved.agentKind !== kind)
      throw Error("未能确认切换结果，请重新打开执行设备。");
    if (attached.value === props.device && local.value?.id === saved.id)
      local.value.agentKind = kind;
    current.value = kind;
    notice.value = "已切换到 " + names[kind] + "，下次调用 Agent 时生效。";
  } catch (e) {
    error.value = (e as Error).message;
    if (alive) void check(kind);
  } finally {
    switching.value = undefined;
    emit("switching", false);
  }
}
</script>
<template>
  <div class="agents" aria-label="本机 Agent" role="group">
    <div class="heading">
      <h3>本机 Agent</h3>
      <span>{{ name }}</span>
    </div>
    <p class="intro">
      仅切换当前项目的 Agent，设备关联、登录会话和用例都会保留。
    </p>
    <template v-if="current">
      <div
        v-for="kind in kinds"
        :key="kind"
        class="option"
        :class="{ chosen: current === kind }"
      >
        <span class="symbol"
          ><component :is="kind === 'codex' ? CodeXml : Orbit" :size="20"
        /></span>
        <div class="info">
          <b>{{ names[kind] }}</b>
          <small
            :class="{ bad: probes[kind]?.ok === false, ok: probes[kind]?.ok }"
            :title="probes[kind]?.version"
          >
            {{
              !probes[kind] ? "检测中…" : probes[kind]?.ok ? "可用" : "连接失败"
            }}
          </small>
          <span>{{ kind === "antigravity" ? "仅文字" : "文字和截图" }}</span>
        </div>
        <span v-if="kind === current" class="using"
          ><Check :size="15" />使用中</span
        >
        <button
          v-else-if="probes[kind]?.ok !== false"
          class="switch"
          :aria-label="'切换到 ' + names[kind]"
          :disabled="!!switching || !probes[kind]?.ok"
          @click="select(kind)"
        >
          {{ switching === kind ? "切换中…" : "切换使用" }}
        </button>
        <div v-if="probes[kind]?.ok === false" class="failure">
          <span>{{ probes[kind]?.version }}</span>
          <button
            :disabled="!!switching"
            @click="check(kind)"
            :aria-label="'重新检测 ' + names[kind]"
          >
            <RefreshCw :size="13" />重新检测
          </button>
        </div>
      </div>
      <p class="note">
        测试目标、页面内容、PR 补丁和为该 Agent 配置的源码可能发送给对应服务商。
      </p>
    </template>
    <p v-else-if="!error" role="status">正在读取项目配置…</p>
    <p v-if="notice" role="status" class="ok">{{ notice }}</p>
    <div v-if="error" role="alert" class="failure">
      <span>{{ error }}</span><button v-if="!current" @click="load">
        重试
      </button>
    </div>
  </div>
</template>
<style scoped>
.agents {
  margin-bottom: 22px;
}
.heading,
.using,
.failure {
  display: flex;
  align-items: center;
  gap: 6px;
}
.heading {
  gap: 10px;
}
.heading h3 {
  margin: 0;
  flex: none;
  font-size: 16px;
}
.heading span {
  font-size: 12px;
  color: #5845c4;
  background: #f2f0ff;
  padding: 3px 9px;
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.intro,
.note,
.info span {
  color: #626d86;
  font-size: 13px;
}
.option {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
  border: 1px solid var(--l);
  padding: 15px;
  border-radius: 12px;
}
.chosen {
  background: #f8f7ff;
  border-color: #b4a9ff;
}
.symbol {
  display: grid;
  place-items: center;
  background: #f1f3fa;
  color: #495779;
  width: 38px;
  height: 38px;
  border-radius: 11px;
}
.chosen .symbol {
  background: #ebe7ff;
  color: var(--p);
}
.info span {
  display: block;
  font-size: 12px;
  margin-top: 3px;
}
.info small {
  display: inline-block;
  margin-left: 9px;
}
.ok {
  color: #147553;
}
.bad,
.failure {
  color: #ac334c;
}
.using,
.switch {
  font-size: 13px;
  color: var(--p);
  font-weight: 600;
}
.using {
  padding: 0 10px;
}
.switch {
  background: #f1efff;
  border-color: transparent;
}
.switch:hover {
  background: #e8e4ff;
}
.failure {
  grid-column: 1/-1;
  justify-content: space-between;
  font-size: 13px;
}
.failure button {
  font-size: 12px;
  padding: 5px 8px;
}
.note {
  font-size: 12px;
}
@media (max-width: 480px) {
  .option {
    gap: 8px;
    padding: 12px 10px;
  }
  .info small {
    display: block;
    margin: 0;
  }
  .symbol {
    width: 30px;
    height: 30px;
  }
  .using,
  .switch {
    padding-inline: 6px;
  }
}
</style>
