<script setup lang="ts">
import { ref, onMounted } from "vue";
import { Share2, X } from "lucide-vue-next";
import { team, caseURL } from "./client";
interface Brief {
  text: string;
  version: string;
  problem?: {
    failedAt: string;
    expected: string;
    observed: string;
    category?: string;
  };
  link?: { token: string; expiresAt: number; text: string };
}
const props = defineProps<{
  owner: boolean;
  taskId: string;
  caseRef: string;
  failed: boolean;
}>();
const modal = ref<HTMLDialogElement>(),
  brief = ref<Brief>(),
  busy = ref(false),
  error = ref(""),
  notice = ref("");
async function request(action = "caseBrief") {
  if (busy.value) return;
  busy.value = true;
  error.value = notice.value = "";
  try {
    const result = await team<Brief>(action, {
      id: props.taskId,
      ref: props.caseRef,
      version: brief.value?.version,
      previous: brief.value?.link?.token,
    });
    if (action === "revokeCaseLink") {
      if (brief.value) brief.value.link = undefined;
      notice.value = "链接已撤销";
    } else brief.value = result;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  if (props.failed) void request();
});
function preview() {
  modal.value?.showModal();
  void request();
}
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    notice.value = "已复制";
  } catch {
    notice.value = "请选中文字手动复制";
  }
}
</script>
<template>
  <dl v-if="failed && brief?.problem">
    <dt>出错位置</dt>
    <dd>{{ brief.problem.failedAt }}</dd>
    <dt>预期</dt>
    <dd>{{ brief.problem.expected }}</dd>
    <dt>实际表现</dt>
    <dd>{{ brief.problem.observed }}</dd>
    <template v-if="brief.problem.category"
      ><dt>分类</dt>
      <dd>{{ brief.problem.category }}</dd></template
    >
  </dl>
  <button type="button" class="share" :disabled="busy" @click="preview">
    <Share2 :size="14" />{{ owner ? "分享给 AI" : "查看用例报告" }}
  </button>
  <span v-if="error && !modal?.open" role="alert">{{ error }}</span>
  <dialog
    ref="modal"
    aria-label="用例报告预览"
    @cancel="busy && $event.preventDefault()"
  >
    <div class="line">
      <strong>用例报告预览</strong
      ><button
        type="button"
        aria-label="关闭预览"
        class="ghost"
        :disabled="busy"
        @click="modal?.close()"
      >
        <X :size="18" />
      </button>
    </div>
    <p v-if="owner">
      持链接者无需登录即可阅读。链接有效期 7
      天，可随时撤销。仅分享下方文字，不附截图和对话。请核对是否包含敏感业务信息。
    </p>
    <p v-else>仅任务发起人可以生成外部链接。</p>
    <p v-if="error" role="alert">
      {{ error }} <button @click="request()">重新预览</button>
    </p>
    <p v-else-if="busy">处理中…</p>
    <template v-else-if="brief">
      <pre>{{ brief.text }}</pre>
      <template v-if="owner && brief.link">
        <p v-if="brief.link.text !== brief.text" role="alert">
          现有链接仍显示旧报告。更新后旧链接立即失效。
        </p>
        <p>
          链接到期时间
          {{ new Date(brief.link.expiresAt * 1000).toLocaleString() }}
        </p>
        <input
          readonly
          aria-label="分享链接"
          :value="caseURL(brief.link.token)"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </template>
      <div class="line">
        <button @click="copy(brief.text)">复制报告</button>
        <template v-if="owner">
          <button v-if="brief.link" @click="request('revokeCaseLink')">
            撤销链接
          </button>
          <button
            v-if="brief.link?.text === brief.text"
            class="primary"
            @click="copy(caseURL(brief.link.token))"
          >
            复制链接
          </button>
          <button v-else class="primary" @click="request('createCaseLink')">
            {{ brief.link ? "更新并替换链接" : "确认生成链接" }}
          </button>
        </template>
      </div>
      <p role="status">{{ notice }}</p>
    </template>
  </dialog>
</template>
<style scoped>
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 14px;
  background: #fff6f6;
  padding: 12px;
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.6;
}
dt,
[role="alert"] {
  color: #af3445;
}
dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.share {
  font-size: 13px;
  color: #5743de;
  margin: 6px 0;
}
dialog {
  color: #191f36;
  border: 1px solid #e3e6f0;
  border-radius: 16px;
  padding: 22px;
  width: min(620px, 94vw);
  max-height: 90dvh;
  box-sizing: border-box;
}
dialog::backdrop {
  background: #17192c66;
}
.line {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}
strong {
  margin-right: auto;
  font-size: 17px;
}
p {
  font-size: 13px;
  line-height: 1.6;
  color: #606a82;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 42dvh;
  overflow: auto;
  background: #f6f7fb;
  padding: 14px;
  border-radius: 10px;
  font-size: 14px;
  font-family: inherit;
  line-height: 1.75;
  user-select: text;
}
input {
  width: 100%;
  margin-bottom: 14px;
  box-sizing: border-box;
}
</style>
