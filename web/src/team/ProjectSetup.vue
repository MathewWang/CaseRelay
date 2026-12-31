<script setup lang="ts">
import MobileTarget from "./MobileTarget.vue";
import { mobileSites, platformName, type Targets } from "./mobile";
import { ref, computed, watchEffect, onUnmounted } from "vue";
import { Globe, PanelsTopLeft, Settings2, ExternalLink } from "lucide-vue-next";
import { local, localCall, attached, type Project } from "./client";
const props = defineProps<{ linked: boolean; readonly?: boolean }>();
const emit = defineEmits<{ ready: [value: boolean]; saved: [] }>();
const p = local.value!;
const kind = ref(p.agentKind || "codex");
const status = ref("");
async function probe() {
  busy.value = true;
  error.value = status.value = "";
  try {
    const result = await localCall<{ ok: boolean; version: string }>(
      "agent-status",
      { ...identity, kind: kind.value },
    );
    if (result.ok) status.value = result.version + " · 可用";
    else error.value = result.version;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const labels = { web: "Web", admin: "运营后台" } as const;
type Site = keyof typeof labels;
const sites: Site[] = ["web", "admin"];
const copyTargets = () =>
  JSON.parse(JSON.stringify(local.value?.mobile || {})) as Targets;
const mobile = ref<Targets>(copyTargets());
const editing = ref(
    !p.env.web && !p.env.admin && !mobileSites.some((s) => p.mobile?.[s]),
  ),
  name = ref(p.name === "默认项目" ? "" : p.name),
  env = ref({ ...p.env });
const error = ref(""),
  message = ref(""),
  busy = ref(false),
  waiting = ref<Site>();
const editingAccount = ref<Site>();
const siteAccounts = ref<
  Record<Site, { username: string; password: string; note: string }>
>({
  web: { username: "", password: "", note: "" },
  admin: { username: "", password: "", note: "" },
});
function presetFor(site: Site) {
  return (local.value?.presets || []).find((x) => x.site === site);
}
function openAccountEdit(site: Site) {
  const existing = presetFor(site);
  siteAccounts.value[site] = {
    username: "",
    password: "",
    note: existing?.note || "",
  };
  editingAccount.value = editingAccount.value === site ? undefined : site;
}
async function saveAccount(site: Site) {
  if (busy.value || props.readonly) return;
  const form = siteAccounts.value[site];
  const existing = presetFor(site);
  if (!form.username.trim()) {
    error.value = "请填写测试账号 / 邮箱 / 手机号";
    return;
  }
  busy.value = true;
  error.value = message.value = "";
  try {
    const next = await localCall<Project>("team/presets", {
      ...identity,
      action: "upsert",
      site,
      username: form.username.trim(),
      password: form.password,
      keepPassword: !!existing?.hasPassword && !form.password,
      note: form.note.trim(),
    });
    if (alive) {
      local.value = next;
      siteAccounts.value[site] = { username: "", password: "", note: "" };
      editingAccount.value = undefined;
      message.value = labels[site] + " 测试账号已加密保存在本机";
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function clearAccount(site: Site) {
  const existing = presetFor(site);
  if (!existing || busy.value || props.readonly) return;
  busy.value = true;
  error.value = message.value = "";
  try {
    const next = await localCall<Project>("team/presets", {
      ...identity,
      action: "remove",
      id: existing.id,
    });
    if (alive) {
      local.value = next;
      editingAccount.value = undefined;
      message.value = "已清除 " + labels[site] + " 测试账号";
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
const configured = computed(() => sites.filter((k) => local.value?.env[k]));
const changed = computed(() =>
  sites.filter(
    (k) => local.value?.env[k] && env.value[k].trim() !== local.value.env[k],
  ),
);
const confirmed = ref(false);
const identity = { projectId: p.id, device: attached.value };
let alive = true;
function cancelWindow(site: Site) {
  return localCall("team/site", { ...identity, site, action: "cancel" }).catch(
    () => {},
  );
}
onUnmounted(() => {
  alive = false;
  if (waiting.value) void cancelWindow(waiting.value);
});
watchEffect(() =>
  emit("ready", !editing.value && !busy.value && !waiting.value),
);
function reset() {
  name.value = local.value!.name;
  kind.value = local.value!.agentKind || "codex";
  status.value = "";
  env.value = { ...local.value!.env };
  mobile.value = copyTargets();
  error.value = message.value = "";
  confirmed.value = false;
  editing.value = false;
}
async function perform(
  action: "login" | "capture" | "save" | "cancel",
  site?: Site,
) {
  if (busy.value || props.readonly) return;
  busy.value = true;
  error.value = message.value = "";
  try {
    if (action === "cancel") {
      if (site) await cancelWindow(site);
      waiting.value = undefined;
      return;
    }
    if (action === "save") {
      if (
        !env.value.web.trim() &&
        !env.value.admin.trim() &&
        !mobileSites.some((s) => mobile.value[s])
      )
        throw Error("请至少配置一个网站或 App");
      for (const s of mobileSites)
        if (mobile.value[s] && (!mobile.value[s]?.id || !mobile.value[s]?.app))
          throw Error("请选择 " + platformName(s) + " 测试设备和应用");
      if (changed.value.length && !confirmed.value)
        throw Error("请确认站点地址变更");
      let next = await localCall<Project>("team/setup", {
        ...identity,
        name: name.value.trim() || local.value!.name,
        ...env.value,
        ...(p.mobile ? { mobile: mobile.value } : {}),
        ...(p.agentKind ? { kind: kind.value } : {}),
      });
      for (const k of sites) {
        const acct = siteAccounts.value[k];
        if (env.value[k].trim() && acct.username.trim()) {
          next = await localCall<Project>("team/presets", {
            ...identity,
            action: "upsert",
            site: k,
            username: acct.username.trim(),
            password: acct.password,
            keepPassword: !!presetFor(k)?.hasPassword && !acct.password,
            note: acct.note.trim(),
          });
          siteAccounts.value[k] = { username: "", password: "", note: "" };
        }
      }
      if (alive) {
        local.value = next;
        reset();
        message.value = "项目配置已保存";
      }
      if (props.linked) emit("saved");
    } else if (site) {
      const next = await localCall<Project>("team/site", {
        ...identity,
        site,
        action,
      });
      if (!alive) {
        if (action === "login") await cancelWindow(site);
        return;
      }
      local.value = next;
      waiting.value = action === "login" ? site : undefined;
      if (action === "capture")
        message.value = labels[site] + " 登录会话已更新";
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
    <p class="hint" v-if="readonly">
      请使用关联这台设备的工作区账号管理登录会话。
    </p>
    <form v-else-if="editing" @submit.prevent="perform('save')">
      <h3>{{ linked ? "编辑项目" : "第 2 步 · 配置项目" }}</h3>
      <label
        >项目名称<input v-model="name" maxlength="48" placeholder="默认项目"
      /></label>
      <template v-if="p.agentKind">
        <label>本机 Agent</label>
        <div class="row controls">
          <select
            aria-label="本机 Agent"
            v-model="kind"
            @change="status = error = ''"
          >
            <option value="codex">Codex</option>
            <option value="antigravity">Antigravity</option>
          </select>
          <button type="button" @click="probe">测试连接</button>
        </div>
        <small v-if="status">{{ status }}</small>
        <small v-if="kind === 'antigravity'"
          >使用本机 agy 登录，暂不支持截图。测试目标、页面文字、控件、PR
          补丁和为此 Agent 配置的源码会交给 Antigravity。</small
        >
      </template>
      <small v-else>更新本机 Runner 后可切换 Agent。</small>
      <p>测试平台可多选，纯 App 项目可留空网站地址。</p>
      <div v-for="k in sites" :key="k" class="siteField">
        <label
          >{{ labels[k]
          }}<input
            :id="k"
            v-model="env[k]"
            type="url"
            placeholder="https://…"
            @input="confirmed = false"
        /></label>
        <details v-if="env[k].trim()" class="accountInline">
          <summary>
            {{
              presetFor(k)
                ? `测试账号：${presetFor(k)!.accountHint}${presetFor(k)!.hasPassword ? "（已设密码）" : ""} · 点击修改`
                : "补充测试账号（选填，用于测试登录流程）"
            }}
          </summary>
          <input
            v-model.trim="siteAccounts[k].username"
            maxlength="120"
            autocomplete="off"
            :placeholder="
              presetFor(k)
                ? '留空保留原账号，或输入新账号 / 邮箱 / 手机号'
                : '账号 / 邮箱 / 手机号'
            "
          />
          <input
            v-model="siteAccounts[k].password"
            type="password"
            maxlength="120"
            autocomplete="new-password"
            :placeholder="
              presetFor(k)?.hasPassword
                ? '留空保留原密码，或输入新密码'
                : '密码（选填，仅本机加密保存）'
            "
          />
          <input
            v-model.trim="siteAccounts[k].note"
            maxlength="160"
            placeholder="登录方式说明（选填，如：点击邮箱登录）"
          />
        </details>
      </div>
      <template v-if="p.mobile">
        <MobileTarget
          v-for="k in mobileSites"
          :key="k"
          v-model="mobile[k]"
          :site="k"
          :project-id="p.id"
        />
      </template>
      <small v-else>请更新本机 Runner 后配置手机测试。</small>
      <label
        >GitHub 仓库 · 可选<input
          id="repo"
          v-model="env.repo"
          placeholder="owner/repo 或 GitHub 仓库链接"
      /></label>
      <small
        >站点地址与会话保存在本机。项目名称、仓库和站点类型同步至团队。</small
      >
      <label v-if="changed.length" class="hint err"
        ><input type="checkbox" v-model="confirmed" />确认更改
        {{ changed.map((k) => labels[k]).join("、") }}
        地址并清除对应站点的旧会话。其他站点不受影响。</label
      >
      <div class="row controls">
        <button class="primary" :disabled="!!changed.length && !confirmed">
          {{ linked ? "保存修改" : "保存并继续" }}</button><button
          type="button"
          v-if="configured.length || mobileSites.some((s) => p.mobile?.[s])"
          @click="reset"
        >
          取消
        </button>
      </div>
    </form>
    <template v-else>
      <div class="row between controls">
        <b>{{ linked ? "站点登录会话" : "第 3 步 · 确认关联项目" }}</b>
        <button
          :disabled="!!waiting"
          @click="
            editing = true;
            message = '';
          "
        >
          <Settings2 :size="15" />修改项目配置
        </button>
      </div>
      <template v-for="k in mobileSites" :key="k">
        <div v-if="local?.mobile?.[k]" class="site">
          <b
            >{{ platformName(k) }} ·
            {{ local.mobile[k]?.kind === "device" ? "真机" : "模拟器" }}</b
          >
          <p>{{ local.mobile[k]?.name }} · {{ local.mobile[k]?.app }}</p>
        </div>
      </template>
      <p v-if="local?.agentKind">
        本机 Agent ·
        {{
          local.agentKind === "antigravity"
            ? "Antigravity（文字模式）"
            : "Codex"
        }}
      </p>
      <p v-if="local?.locked" class="hint err">
        会话库已锁定，请解锁本机钥匙串后重新加载。
      </p>
      <div
        v-for="k in configured"
        :key="k"
        class="site"
        :aria-label="labels[k]"
        role="group"
      >
        <div class="row">
          <component :is="k === 'web' ? Globe : PanelsTopLeft" :size="17" />
          <b>{{ labels[k] }}</b>
          <span
            class="status"
            :class="{ saved: local?.sessions?.includes(k) }"
            >{{
              waiting === k
                ? "等待登录"
                : local?.sessions?.includes(k)
                  ? "已保存会话"
                  : local?.expired?.includes(k)
                    ? "会话已过期"
                    : "未保存会话"
            }}</span
          >
        </div>
        <p>{{ local?.env[k] }}</p>
        <p v-if="presetFor(k)" class="accountSummary">
          测试账号 · {{ presetFor(k)!.accountHint
          }}{{ presetFor(k)!.hasPassword ? " · 已设密码" : ""
          }}{{ presetFor(k)!.note ? " · " + presetFor(k)!.note : "" }}
        </p>
        <div class="row" v-if="waiting === k">
          <button class="primary" @click="perform('capture', k)">
            使用会话
          </button>
          <button @click="perform('cancel', k)">取消登录</button>
        </div>
        <div v-else class="row">
          <button
            :disabled="!!waiting || local?.locked"
            @click="perform('login', k)"
          >
            <ExternalLink :size="15" />{{
              local?.sessions?.includes(k) || local?.expired?.includes(k)
                ? "重新登录"
                : "打开登录"
            }}
          </button>
          <button
            v-if="!readonly"
            type="button"
            :disabled="!!waiting || local?.locked"
            @click="openAccountEdit(k)"
          >
            {{
              editingAccount === k
                ? "收起"
                : presetFor(k)
                  ? "修改测试账号"
                  : "补充测试账号"
            }}
          </button>
        </div>
        <form
          v-if="editingAccount === k && !readonly"
          class="accountForm"
          @submit.prevent="saveAccount(k)"
        >
          <input
            v-model.trim="siteAccounts[k].username"
            required
            maxlength="120"
            autocomplete="off"
            placeholder="测试账号 / 邮箱 / 手机号"
          />
          <input
            v-model="siteAccounts[k].password"
            type="password"
            maxlength="120"
            autocomplete="new-password"
            :placeholder="
              presetFor(k)?.hasPassword
                ? '留空保留原密码，或输入新密码'
                : '密码（选填，仅本机加密保存）'
            "
          />
          <input
            v-model.trim="siteAccounts[k].note"
            maxlength="160"
            placeholder="登录方式说明（选填，如：点击邮箱登录）"
          />
          <div class="row">
            <button class="primary">保存账号</button>
            <button v-if="presetFor(k)" type="button" @click="clearAccount(k)">
              清空账号
            </button>
          </div>
        </form>
      </div>
      <p v-if="waiting" class="hint">
        在新开的 Chrome 窗口登录
        {{
          labels[waiting]
        }}，进入要测试的业务页面，保持窗口打开，回到这里点「使用会话」。取消会保留原会话。
      </p>
      <small
        >{{ local?.env.repo || "未配置仓库" }} ·
        登录会话与测试账号仅加密保存在本机。请勿在任务说明里填写密码。</small
      >
      <p v-if="linked">
        <small>更换会话或站点后，旧用例可能需要重新生成并确认。</small>
      </p>
    </template>
  </section>
  <p v-if="busy" class="hint" role="status">正在连接本机 Runner…</p>
  <p v-if="message" class="hint" role="status">{{ message }}</p>
  <p v-if="error" class="hint err" role="alert">{{ error }}</p>
</template>
<style scoped>
.controls {
  margin: 16px 0;
  flex-wrap: wrap;
}
.site {
  border: 1px solid var(--l);
  border-radius: 12px;
  padding: 16px;
  margin: 12px 0;
}
.site p {
  overflow-wrap: anywhere;
  color: #616b80;
}
.status {
  font-size: 12px;
  color: #626a7b;
  padding: 3px 9px;
  border-radius: 20px;
  background: #f3f4f8;
}
.saved {
  color: #097654;
  background: #e1f7ee;
}
.siteField {
  margin-bottom: 10px;
}
.accountInline {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #f8f9fc;
  font-size: 13px;
}
.accountInline summary {
  cursor: pointer;
  color: var(--p);
}
.accountInline input,
.accountForm input {
  width: 100%;
  margin-top: 8px;
}
.accountSummary {
  font-size: 13px;
  color: #363d52 !important;
  margin: 6px 0 10px;
}
.accountForm {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--l);
}
.accountForm .row {
  margin-top: 10px;
}
</style>
