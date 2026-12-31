<script setup lang="ts">
import { ref } from "vue";
import { RefreshCw, Smartphone } from "lucide-vue-next";
import { localCall, attached } from "./client";
import { platformName, type Platform, type Phone, type Target } from "./mobile";
const props = defineProps<{ site: Platform; projectId: string }>();
const target = defineModel<Target>();
const devices = ref<Phone[]>([]);
const apps = ref<{ app: string; name: string }[]>([]);
const busy = ref(""),
  error = ref("");
const selected = ref("");
const key = (d: Phone) => d.kind + "/" + d.id;
const fields = () => ({
  site: props.site,
  device: attached.value,
  projectId: props.projectId,
});
async function refresh() {
  busy.value = "正在检测设备…";
  error.value = "";
  try {
    devices.value = await localCall("team/mobile", {
      ...fields(),
      action: "list",
    });
    if (!devices.value.length)
      error.value = "未检测到设备，请连接手机或配置本机模拟器。";
    if (target.value?.id) selected.value = key(target.value);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
}
function enable(flag: boolean) {
  if (!flag) {
    target.value = undefined;
    apps.value = [];
    selected.value = "";
    return;
  }
  target.value = { id: "", name: "", kind: "device", app: "" };
  void refresh();
}
async function load() {
  const d = devices.value.find((x) => key(x) === selected.value);
  if (!d) return;
  const previous = target.value;
  const same = previous && key(previous) === key(d);
  target.value = { ...d, app: same ? previous.app : "" };
  apps.value = [];
  busy.value =
    d.ready || d.kind === "device"
      ? "正在读取应用…"
      : "正在启动模拟器并读取应用…";
  error.value = "";
  try {
    apps.value = await localCall("team/mobile", {
      ...fields(),
      action: "apps",
      id: d.id,
      kind: d.kind,
    });
    if (!apps.value.some((a) => a.app === target.value?.app))
      target.value.app = "";
    if (!apps.value.length)
      error.value = "设备未安装测试 App，请安装后重新读取。";
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
}
</script>
<template>
  <div class="mobileTarget" :class="{ active: target }">
    <div class="row between">
      <label class="platform"
        ><input
          type="checkbox"
          :checked="!!target"
          :disabled="!!busy"
          @change="enable(($event.target as HTMLInputElement).checked)"
        /><Smartphone :size="16" />{{ platformName(site) }} App</label
      >
      <button type="button" v-if="target" :disabled="!!busy" @click="refresh">
        <RefreshCw :size="13" />刷新设备
      </button>
    </div>
    <template v-if="target">
      <label
        >测试设备
        <select
          v-model="selected"
          :disabled="!!busy"
          @change="load"
          @focus="!devices.length && !busy && refresh()"
        >
          <option disabled value="">
            {{ target.name || "请选择真机或本机模拟器" }}
          </option>
          <option
            v-if="
              target.id && selected && !devices.some((d) => key(d) === selected)
            "
            :value="selected"
          >
            {{ target.name }} · 未连接
          </option>
          <option v-for="d in devices" :key="key(d)" :value="key(d)">
            {{ d.name }} ·
            {{
              d.kind === "device"
                ? d.ready
                  ? "真机已连接"
                  : "真机未连接"
                : d.ready
                  ? "模拟器已启动"
                  : "模拟器未启动"
            }}
          </option>
        </select></label
      >
      <label
        >测试应用
        <select v-model="target.app" :disabled="!!busy || !apps.length">
          <option value="" disabled>请选择已安装的应用</option>
          <option v-if="target.app && !apps.length" :value="target.app">
            {{ target.app }}
          </option>
          <option v-for="a in apps" :key="a.app" :value="a.app">
            {{ a.name }} · {{ a.app }}
          </option>
        </select></label
      >
      <small v-if="busy" role="status">{{ busy }}</small>
      <small v-else class="note"
        >选择模拟器后会自动启动。请提前登录测试账号。生成用例时会向个人 Agent
        提供过滤后的界面文字。</small
      >
      <p class="err" v-if="error">{{ error }}</p>
      <button v-if="selected && !busy" type="button" @click="load">
        重新读取应用
      </button>
    </template>
  </div>
</template>
<style scoped>
.mobileTarget {
  border: 1px solid #e1e5f1;
  border-radius: 10px;
  padding: 12px 14px;
  margin: 10px 0;
}
.active {
  border-color: #c7bfff;
  background: #faf9ff;
}
.mobileTarget .platform {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-weight: 600;
}
.platform input {
  width: auto;
  margin: 0;
  accent-color: #634cff;
}
.mobileTarget select {
  width: 100%;
  display: block;
  margin: 6px 0 9px;
  text-overflow: ellipsis;
}
.mobileTarget button {
  font-size: 12px;
  padding: 6px 9px;
  min-height: 30px;
}
.note {
  display: block;
  color: #64708c;
  line-height: 1.6;
  margin: 9px 0;
}
</style>
