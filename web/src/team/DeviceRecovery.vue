<script setup lang="ts">
import { ref } from "vue";
import { localCall, team, type Device } from "./client";
const props = defineProps<{ device: Device; attached: string }>();
const emit = defineEmits<{ done: [projectId?: string] }>();
type Saved = {
  id: string;
  name: string;
  web: string;
  ios?: string;
  android?: string;
  admin: string;
  repo: string;
  kind: string;
};
type Snapshot = { projects: Saved[]; version?: number };
const draft = ref<Snapshot>(),
  busy = ref(false),
  message = ref("");
const counts = ref<{ runs: number; shots: number }>();
async function cache(commit = false) {
  busy.value = true;
  message.value = "";
  try {
    const result = await localCall<{ runs: number; shots: number }>(
      "team/cache",
      { device: props.device.id, commit },
    );
    counts.value = commit ? undefined : result;
    if (commit)
      message.value =
        "已清理 " + result.runs + " 条本机缓存、" + result.shots + " 张截图。";
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function perform(confirm = false) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  const device = props.device.id;
  try {
    if (!confirm) {
      draft.value = props.attached
        ? await localCall<Snapshot>("team/export", { device })
        : await team<Snapshot>("deviceBackup", { device });
      return;
    }
    if (!draft.value) return;
    if (props.attached) {
      await team("backupDevice", { device, projects: draft.value.projects });
      message.value = "已备份。站点或项目变更后请更新备份。";
      emit("done");
    } else {
      await localCall("team/restore", {
        device,
        projects: draft.value.projects,
      });
      const restored = await team<Snapshot & { token: string }>(
        "restoreDevice",
        { device, version: draft.value.version },
      );
      const { projectId } = await localCall<{ projectId: string }>(
        "team/restore",
        { device, ...restored, limit: props.device.limit },
      );
      emit("done", projectId);
    }
    draft.value = undefined;
  } catch (e) {
    message.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section v-if="attached === device.id || (!attached && device.backupAt)">
    <button v-if="!draft && !counts" :disabled="busy" @click="perform()">
      {{
        attached
          ? device.backupAt
            ? "更新项目备份"
            : "备份项目配置"
          : "在本机恢复项目"
      }}
    </button>
    <button
      v-if="attached && !counts && !draft"
      :disabled="busy"
      @click="cache()"
    >
      本机缓存
    </button>
    <template v-if="counts">
      <p>
        本设备有 {{ counts.runs }} 条已同步超过 14 天的执行记录、{{
          counts.shots
        }}
        张关联截图。清理仅删除本机缓存，未共享的截图将无法找回。团队报告和登录会话保留。
      </p>
      <button :disabled="busy" @click="counts = undefined">关闭</button>
      <button v-if="counts.runs" :disabled="busy" @click="cache(true)">
        确认清理本机缓存
      </button>
    </template>
    <template v-if="draft">
      <p>
        {{
          attached
            ? "将以下配置保存到 AWS，仅本人可恢复。更换电脑前请关闭本机 Runner，保留设备关联。"
            : "确认后原设备连接会失效。请先关闭原 Runner 两分钟，并在全新的 Runner 上恢复。恢复后重新登录站点，重新确认用例。"
        }}
        备份只保存配置，不包含设备标识、登录会话、密钥和本地文件。恢复后需重新选择手机，默认关闭截图共享。
      </p>
      <p v-for="p in draft.projects" :key="p.id">
        <b>{{ p.name }}</b> · {{ p.kind }} · {{ p.repo }}<br />{{
          [p.web, p.admin, p.ios, p.android].filter(Boolean).join(" · ")
        }}
      </p>
      <button :disabled="busy" @click="draft = undefined">取消</button>
      <button :disabled="busy" class="primary" @click="perform(true)">
        {{ attached ? "确认备份" : "确认接管并恢复" }}
      </button>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
<style scoped>
section {
  overflow-wrap: anywhere;
  margin: 8px 0;
  font-size: 13px;
  line-height: 1.6;
}
button {
  margin: 4px 6px 0 0;
  font-size: 13px;
}
</style>
