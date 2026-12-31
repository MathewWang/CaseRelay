<script setup lang="ts">
import { confirmAction } from "../shared/confirmation";
import { onMounted, ref } from "vue";
import { api } from "../api";
import { state, panel, update, close, note } from "../workspace";
import Drawer from "../shared/Drawer.vue";
import Accounts from "./Accounts.vue";
const setupDevice =
  location.hash === "#device" && !state.value.env.web && !state.value.env.admin;
const firstName = ref(state.value.name === "默认项目" ? "" : state.value.name);
const sites = ["web", "admin"] as const;
const rename = panel.value === "rename";
const name = ref(rename ? state.value.name : ""),
  error = ref(""),
  busy = ref(false);
const env = ref({ ...state.value.env }),
  agent = ref({ ...state.value.agent }),
  connection = ref("");
function switchProject(id: string, setup = false) {
  localStorage.setItem("relayProject", id);
  if (id === state.value.id && !setup) return close();
  location.assign(
    "/?project=" + encodeURIComponent(id) + (setup ? "#settings" : ""),
  );
}
async function saveProject() {
  busy.value = true;
  try {
    const next = await api(rename ? "projects/rename" : "projects/create", {
      name: name.value,
    });
    if (rename) {
      update(next);
      close();
      note("已更新项目名称");
    } else switchProject(next.id, true);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function save() {
  if (
    state.value.accounts.some(
      (p) => env.value[p.site].trim() !== state.value.env[p.site],
    ) &&
    !(await confirmAction({
      title: "保存新网址？",
      message: "变更网址的站点将清除已保存的测试账号会话，需要重新登录。",
      action: "确认保存",
    }))
  )
    return;
  if (setupDevice) {
    if (!env.value.web.trim() && !env.value.admin.trim())
      return note("请填写至少一个测试地址");
    if (firstName.value.trim() && firstName.value.trim() !== state.value.name)
      update(await api("projects/rename", { name: firstName.value }));
  }
  update(await api("settings", env.value));
  if (setupDevice) {
    panel.value = "device";
    return;
  }
  close();
  note("已保存在本机");
}
async function cleanupShots() {
  if (
    !(await confirmAction({
      title: "清理历史截图？",
      message: "将清理 14 天前或超出最近 30 条的任务截图，保留任务文字记录。",
      action: "确认清理",
    }))
  )
    return;
  busy.value = true;
  try {
    const res = await api("cleanup", { keepRuns: 30, maxAgeDays: 14 });
    update(res.project);
    note(
      res.removedShots
        ? `已清理 ${res.removedShots} 张历史截图`
        : "没有需要清理的历史截图",
    );
  } finally {
    busy.value = false;
  }
}
async function logout() {
  if (
    await confirmAction({
      title: "清空登录会话？",
      subject: state.value.name,
      message: "将移除此项目所有站点保存的登录会话，需要重新登录。",
      action: "确认清空",
    })
  ) {
    await api("logout");
    update(await api("state"));
  }
}
async function probe() {
  connection.value = "检查版本与登录…";
  const c = await api("agent-status", { kind: agent.value.kind });
  connection.value = (c.ok ? "已登录 · " : "") + c.version;
}
async function saveAgent() {
  update(await api("agent", agent.value));
  close();
  note("已保存本机 Agent");
}
onMounted(async () => {
  if (panel.value === "agent") {
    agent.value.kind ??= "codex";
    await probe();
  }
  if (panel.value === "projects") update(await api("state"));
});
</script>
<template>
  <Drawer v-if="panel === 'projects'" title="切换项目"
    ><p>每个项目独立管理测试地址、仓库、Agent 配置、登录会话和测试记录。</p>
    <div
      v-for="p in state.projects"
      :key="p.id"
      class="item"
      :class="{ chosen: p.id === state.id }"
    >
      <button class="ghost grow projectChoice" @click="switchProject(p.id)">
        <span class="grow"
          >{{ p.name }}<br /><small
            >{{ p.count }} 条测试记录{{
              p.id === state.id ? " · 当前项目" : ""
            }}</small
          ></span
        ></button
      ><button v-if="p.id === state.id" @click="panel = 'rename'">
        重命名
      </button>
    </div>
    <template #footer
      ><button @click="panel = 'settings'">项目设置</button
      ><button class="primary" @click="panel = 'create'">
        新建项目
      </button></template
    ></Drawer
  >
  <Drawer
    v-else-if="rename || panel === 'create'"
    :title="rename ? '重命名项目' : '新建项目'"
    :busy="busy"
  >
    <form id="projectFormEl" @submit.prevent="saveProject">
      <label
        >项目名称<input
          id="projectName"
          v-model="name"
          maxlength="48"
          required
          autocomplete="off"
          placeholder="例如，运营平台"
      /></label>
      <p>
        {{
          rename
            ? "重命名会保留当前配置和全部测试记录。"
            : "创建后进入项目设置。新项目不会复制当前项目的账号、站点或记录。"
        }}
      </p>
      <p role="alert">{{ error }}</p>
    </form>
    <template #footer
      ><button @click="panel = 'projects'">返回</button
      ><button form="projectFormEl" class="primary">
        {{ rename ? "保存名称" : "创建项目" }}
      </button></template
    ></Drawer
  >
  <Drawer v-else-if="panel === 'agent'" title="配置本地 Agent"
    ><div class="hint row">
      <span class="grow">{{ connection }}</span><button @click="probe">
        测试连接
      </button>
    </div>
    <label
      >本机 Agent<select
        v-model="agent.kind"
        @change="
          agent.model = '';
          agent.files = '';
          agent.name =
            agent.kind === 'antigravity' ? 'Antigravity' : 'CaseRelay Codex';
          connection = '';
        "
      >
        <option value="codex">Codex</option>
        <option value="antigravity">Antigravity</option>
      </select></label
    >
    <small v-if="agent.kind === 'antigravity'"
      >请先运行 agy 登录。仅支持文字，无法处理截图。</small
    >
    <label>Agent 名称<input id="agentName" v-model="agent.name" /></label>
    <label
      >模型 · 可选<input
        id="modelName"
        v-model="agent.model"
        placeholder="使用 CLI 默认模型"
    /></label>
    <label>本地项目目录<input id="rootPath" v-model="agent.root" /></label>
    <label
      >参与规划的文件 · 可选<textarea
        id="sourceFiles"
        v-model="agent.files"
        rows="3"
        placeholder="src/Home.tsx&#10;README.md"
      />
    </label>
    <small
      >每行一个项目内的相对路径。固定站点规划时提交给所选 Agent，最多 4
      个文件，每个前 5000
      字。只选允许共享的源码，不要包含密钥。留空则不读取源码。</small
    >
    <h3>本机分工</h3>
    <p>
      所选 Agent 生成步骤和分析失败原因。Playwright 使用 Chrome
      执行已确认的操作并留存截图。
    </p>
    <template #footer
      ><button @click="panel = 'settings'">项目设置</button
      ><button class="primary" @click="saveAgent">保存 Agent</button></template
    ></Drawer
  >
  <Drawer v-else :title="setupDevice ? '第 1 步 · 配置测试项目' : '项目设置'">
    <template v-if="setupDevice">
      <p class="hint">
        请填写一个你有权测试的站点。地址保存在这台电脑，下一步授权工作区连接本机。
      </p>
      <label
        >项目名称<input
          v-model="firstName"
          maxlength="48"
          placeholder="默认项目"
      /></label>
    </template>
    <div v-else class="item">
      <b class="grow">{{ state.name }}</b><button @click="panel = 'rename'">
        重命名
      </button>
    </div>
    <h3>固定测试地址</h3>
    <p>填写允许测试的站点，可只填一个。AI 测试可复用手动登录的会话。</p>
    <label
      >Web<input id="web" v-model="env.web" placeholder="https://…" /></label
    ><label
      >运营后台<input
        id="admin"
        v-model="env.admin"
        placeholder="https://…" /></label
    ><label
      >GitHub 仓库 · 可选<input
        id="repo"
        v-model="env.repo"
        placeholder="owner/repo 或 GitHub 仓库链接"
    /></label>
    <small>仓库使用本机 gh 读取。选择 PR 或 Tag 不会部署代码。</small>
    <template v-if="state.sessionLocked"
      ><p class="hint err">本机钥匙串或会话文件不可用，已保留原文件。</p>
      <button
        @click="
          async () => update(await api('accounts', { action: 'restore' }))
        "
      >
        重新加载
      </button></template
    >
    <template v-else-if="state.env.web || state.env.admin"
      ><h3>测试账号 · 本机加密保存</h3>
      <small
        >登录后点击「使用会话」。服务重启自动恢复。移除会话只删除 CaseRelay
        保存的登录状态，不会注销网站账号。修改网址会清除该站点原有会话。</small
      >
      <Accounts
        v-for="k in sites.filter((k) => state.env[k])"
        :key="k"
        :site="k"
      /><button @click="logout">清空会话</button></template
    >
    <p v-else class="hint">保存网址后，重新打开项目设置可添加测试账号。</p>
    <template v-if="!setupDevice">
      <h3>本机存储维护</h3>
      <small
        >保留最近 30 条且 14
        天内的任务截图，清理更早的历史截图以释放磁盘空间。</small
      >
      <div>
        <button @click="cleanupShots">清理历史截图</button>
      </div>
    </template>
    <template #footer
      ><button class="primary" @click="save">
        {{ setupDevice ? "保存并继续" : "保存配置" }}
      </button></template
    >
  </Drawer>
</template>
