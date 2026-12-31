<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { Smartphone, X } from "lucide-vue-next";
import { promptDevice, platformName, type Platform } from "./mobile";
const pending = promptDevice.value!;
const dialog = ref<HTMLDialogElement>();
const missing = ref(pending.missing);
const choice = ref(missing.value.alternatives[0]?.id || "");
const choices: Partial<Record<Platform, string>> = {};
const waiting = ref(false),
  checking = ref(false),
  error = ref("");
let timer: number | undefined,
  closed = false;
onMounted(() => dialog.value?.showModal());
onUnmounted(() => {
  closed = true;
  clearTimeout(timer);
  dialog.value?.close();
  if (promptDevice.value === pending) pending.done();
});
async function check(sim = false) {
  if (checking.value || closed) return;
  clearTimeout(timer);
  const site = missing.value.site;
  waiting.value = !sim;
  checking.value = true;
  error.value = "";
  if (sim) choices[site] = choice.value;
  else delete choices[site];
  try {
    const result = await pending.probe({ ...choices });
    if (closed) return;
    if (!result.missing) return pending.done(result.ticket);
    const next = result.missing;
    if (next.site !== site || sim) waiting.value = false;
    missing.value = next;
    if (
      next.site !== site ||
      !next.alternatives.some((d) => d.id === choice.value)
    )
      choice.value = next.alternatives[0]?.id || "";
    if (waiting.value) timer = window.setTimeout(() => check(), 3000);
  } catch (e) {
    error.value = (e as Error).message;
    waiting.value = false;
  } finally {
    checking.value = false;
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="phoneDialog"
    aria-labelledby="connectPhone"
    @cancel.prevent="pending.done()"
  >
    <div class="head">
      <Smartphone :size="20" /><strong id="connectPhone">{{
        missing.physical ? "未连接测试手机" : "找不到模拟器"
      }}</strong
      ><button aria-label="关闭设备选择" @click="pending.done()">
        <X :size="18" />
      </button>
    </div>
    <p>{{ platformName(missing.site) }} · {{ missing.name }}</p>
    <p v-if="missing.physical" class="hint">
      请连接并解锁手机，允许本机调试。选择等待后，连接成功会自动开始测试。
    </p>
    <template v-if="missing.alternatives.length">
      <label
        >本次使用的 {{ platformName(missing.site) }} 模拟器
        <select v-model="choice" :disabled="checking" aria-label="本次模拟器">
          <option v-for="d in missing.alternatives" :key="d.id" :value="d.id">
            {{ d.name }} · {{ d.ready ? "已启动" : "未启动" }}
          </option>
        </select></label
      >
      <small
        >仅对本次生效。请使用安装了相同 App 且已准备好测试账号的模拟器。</small
      >
    </template>
    <small v-else>本机暂无同平台模拟器。</small>
    <p role="status" v-if="checking || waiting">
      {{
        checking && choices[missing.site]
          ? "正在启动并检查模拟器…"
          : "正在等待设备连接…"
      }}
    </p>
    <p class="err" v-if="error">{{ error }}</p>
    <div class="actions">
      <button @click="pending.done()">取消</button>
      <button v-if="choice" :disabled="checking" @click="check(true)">
        本次使用模拟器
      </button>
      <button class="primary" :disabled="waiting || checking" @click="check()">
        {{
          waiting
            ? "等待连接中…"
            : missing.physical
              ? "等待真机连接"
              : "重新检测"
        }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.phoneDialog {
  width: min(448px, 94vw);
  padding: 24px;
  border: 1px solid #e4e5f1;
  border-radius: 18px;
  color: #191e32;
  box-shadow: 0 24px 90px #18235426;
}
.phoneDialog::backdrop {
  background: #151b364d;
  backdrop-filter: blur(3px);
}
.head,
.actions {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}
.head strong {
  flex: 1;
  font-size: 17px;
}
.head svg {
  color: #634af6;
}
.head button {
  padding: 5px;
  border: 0;
}
.actions {
  margin-top: 22px;
  justify-content: flex-end;
}
.phoneDialog select {
  display: block;
  width: 100%;
  margin: 7px 0;
}
.phoneDialog p {
  line-height: 1.65;
  margin: 13px 0;
}
.phoneDialog small {
  color: #6b758c;
  line-height: 1.6;
}
</style>
