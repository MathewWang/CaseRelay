<script setup lang="ts">
import { ref, computed, watchEffect } from "vue";
import { local, localCall, type Project } from "./client";
const p = local.value!;
const sites = ["web", "admin"] as const;
const name = ref(p.name === "默认项目" ? "" : p.name);
const env = ref({ ...p.env });
const editing = ref(!p.env.web && !p.env.admin);
const error = ref(""),
  busy = ref(false),
  waiting = ref("");
const configured = computed(() => sites.filter((k) => local.value?.env[k]));
defineProps<{ editable: boolean }>();
const emit = defineEmits<{ ready: [value: boolean] }>();
watchEffect(() =>
  emit("ready", !editing.value && !busy.value && !waiting.value),
);
async function perform(action: string, site?: string) {
  if (busy.value) return;
  error.value = "";
  busy.value = true;
  try {
    if (action === "save") {
      if (!env.value.web.trim() && !env.value.admin.trim())
        throw Error("请至少填写一个测试地址");
      if (
        sites.some(
          (k) =>
            env.value[k].trim() !== local.value?.env[k] &&
            local.value?.sessions?.includes(k),
        ) &&
        !confirm("修改站点地址会清除该站点已有登录会话，继续吗？")
      )
        return;
      local.value = await localCall<Project>("team/setup", {
        projectId: p.id,
        name: name.value.trim() || p.name,
        ...env.value,
      });
      editing.value = false;
      env.value = { ...local.value.env };
    } else {
      local.value = await localCall<Project>("team/site", {
        projectId: p.id,
        site,
        action,
      });
      waiting.value = action === "login" ? site! : "";
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section :inert="busy">
    <form v-if="editing" @submit.prevent="perform('save')">
      <h3>第 2 步 · 配置项目</h3>
      <label
        >项目名称<input v-model="name" maxlength="48" placeholder="默认项目"
      /></label>
      <p>至少填写一个有权测试的站点。需要登录的站点可在下一步授权。</p>
      <label
        >Web<input
          id="web"
          v-model="env.web"
          type="url"
          placeholder="https://…"
      /></label>
      <label
        >运营后台<input
          id="admin"
          v-model="env.admin"
          type="url"
          placeholder="https://…"
      /></label>
      <label
        >GitHub 仓库 · 可选<input
          id="repo"
          v-model="env.repo"
          placeholder="owner/repo 或 GitHub 仓库链接"
      /></label>
      <small>盲测可留空仓库。项目设置直接保存到这台电脑。</small>
      <p><button class="primary">保存并继续</button></p>
    </form>
    <template v-else>
      <h3>{{ editable ? "第 3 步 · 确认关联项目" : "项目站点与登录会话" }}</h3>
      <button v-if="editable && !waiting" @click="editing = true">
        修改项目配置
      </button>
      <div v-for="k in configured" :key="k" class="item">
        <div class="grow">
          <b
            >{{ k === "web" ? "Web" : "运营后台" }} ·
            {{ local?.sessions?.includes(k) ? "已保存会话" : "登录可选" }}</b
          >
          <p style="overflow-wrap: anywhere">{{ local?.env[k] }}</p>
        </div>
        <button v-if="waiting === k" @click="perform('capture', k)">
          使用会话
        </button>
        <button v-else :disabled="!!waiting" @click="perform('login', k)">
          {{ local?.sessions?.includes(k) ? "重新登录" : "打开登录" }}
        </button>
      </div>
      <p v-if="waiting" class="hint">
        在新窗口登录并进入业务页面，保留窗口，回到这里点击「使用会话」。
        <button @click="waiting = ''">稍后登录</button>
      </p>
      <small
        >站点登录状态加密保存在本机。{{
          local?.env.repo || "未配置仓库，可发起盲测。"
        }}</small
      >
    </template>
  </section>
  <p v-if="error" class="hint err">{{ error }}</p>
</template>
