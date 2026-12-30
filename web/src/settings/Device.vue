<script setup lang="ts">
import { onMounted, ref } from "vue";
import Drawer from "../shared/Drawer.vue";
import { cloud, request, runner } from "../connection";
import { state, panel } from "../workspace";
import { api } from "../api";
const status = ref<{ origin: string; active: boolean }>();
const agent = ref("正在检测 Agent…");
async function refresh() {
  if (!cloud) status.value = await (await request("/pair/status", {})).json();
  const c = await api("agent-status");
  agent.value = (c.ok ? "已登录 · " : "") + c.version;
}
async function launch() {
  const result = await (await request("/pair/start", {})).json();
  if (!result.code) throw Error(result.error);
  location.assign(result.origin + "/#pair=" + result.code);
}
async function revoke() {
  await request("/pair/revoke", {});
  await refresh();
}
onMounted(refresh);
</script>
<template>
  <Drawer title="执行设备">
    <h3>第 2 步 · 授权本机 Agent</h3>
    <p>{{ state.name }} · 本机 Runner 已启动</p>
    <button @click="panel = 'settings'">项目设置与站点登录</button>
    <p>{{ agent }}</p>
    <p>
      不同项目可在本机同时执行，同一项目依次执行。请保持 Runner
      运行。登录快照、用例和截图保存在这台设备。
    </p>
    <div v-if="cloud" class="hint">
      已关联 AWS 工作区。会话最长 12 小时，关闭标签页后可在<a
        :href="runner + '/#device'"
        target="_blank"
        rel="noreferrer"
        >本机设备页</a
      >重新关联。
    </div>
    <template v-else-if="status?.origin">
      <h3>AWS 工作区</h3>
      <p>{{ status.origin }}</p>
      <p>
        授权后将返回工作区，请允许 Chrome
        访问本地网络，再点击「确认关联项目」。登录后确认关联项目，Runner
        将持续领取该账号的任务。仅连接你信任的工作区。
      </p>
      <button class="primary" @click="launch">关联并打开云端工作区</button>
      <button v-if="status.active" @click="revoke">断开云端连接</button>
    </template>
    <p v-else-if="status">
      当前为本地模式。部署 AWS 工作区后重启 Runner 即可关联。
    </p>
  </Drawer>
</template>
