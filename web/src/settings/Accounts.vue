<script setup lang="ts">
import { confirmAction } from "../shared/confirmation";
import { computed, ref } from "vue";
import { api } from "../api";
import { state, note, update } from "../workspace";
import type { Site } from "../types";
const props = defineProps<{ site: Site; task?: boolean }>();
const selected = defineModel<Site[]>({ default: () => [] });
const k = props.site;
const profiles = computed(() =>
  state.value.accounts.filter((p) => p.site === k),
);
const current = computed(() => profiles.value.find((p) => p.active));
const title = k === "admin" ? "运营后台" : "Web";
const status = computed(() =>
  current.value
    ? current.value.name +
      " · " +
      { checked: "未检测到登录拦截", saved: "已保存", expired: "已过期" }[
        current.value.status
      ]
    : "未连接会话",
);
const pending = ref(false),
  name = ref(""),
  busy = ref(false);
async function act(action: string, id?: string) {
  if (
    action === "forget" &&
    !(await confirmAction({
      title: "移除登录会话？",
      subject: title + " · " + current.value?.name,
      message: "将移除此账号在 CaseRelay 中保存的登录会话。",
      action: "确认移除",
    }))
  )
    return;
  busy.value = true;
  try {
    if (action === "login" || action === "add") {
      if (action === "add" && !name.value.trim())
        return note("请输入新账号别名");
      await api("login", {
        site: k,
        name: action === "add" ? name.value.trim() : undefined,
      });
      pending.value = true;
      if (props.task && !selected.value.includes(k)) selected.value.push(k);
      return note("在 Chrome 登录后，回到这里点击「使用会话」");
    }
    if (action === "capture") {
      await api("capture", { site: k, current: props.task });
      note("登录状态已加密保存到本机");
    } else await api("accounts", { action, site: k, id });
    pending.value = false;
  } finally {
    busy.value = false;
    update(await api("state"));
  }
}
</script>
<template>
  <div :class="task ? 'item' : 'step'" :inert="busy">
    <div v-if="task" class="grow">
      <label style="margin: 0"
        ><input v-model="selected" type="checkbox" :value="site" /><b>{{
          title
        }}</b>
        · {{ status }}</label
      ><small>{{ state.env[site] }}</small>
    </div>
    <b v-else>{{ title }} · {{ status }}</b>
    <div class="row">
      <select
        v-if="profiles.length"
        :aria-label="site + ' 测试账号'"
        :value="current?.id || ''"
        @change="act('select', ($event.target as HTMLSelectElement).value)"
      >
        <option value="">不使用账号</option>
        <option v-for="p in profiles" :key="p.id" :value="p.id">
          {{ p.name }}{{ p.status === "expired" ? " · 已过期" : "" }}
        </option>
      </select>
      <button v-if="!task && current" @click="act('forget', current.id)">
        移除账号
      </button>
    </div>
    <div class="row">
      <button @click="act('login')">
        {{
          pending ? "重新打开" : current ? "重新登录" : "打开登录"
        }}</button><button
        v-if="!task || pending"
        :class="{ primary: task }"
        @click="act('capture')"
      >
        使用会话</button
      ><button
        v-if="!task && state.sessions.includes(site)"
        @click="act('check')"
      >
        检查登录
      </button>
    </div>
    <small v-if="pending"
      >登录后保持窗口打开。可手动打开业务页面，点击「使用会话」后从该页面开始测试。会话加密保存在本机。</small
    >
    <details v-if="!task">
      <summary>添加账号</summary>
      <input
        :id="'new-' + site"
        v-model="name"
        maxlength="40"
        placeholder="新账号别名，例如 QA 2"
      /><button @click="act('add')">打开新账号登录窗口</button>
    </details>
  </div>
</template>
