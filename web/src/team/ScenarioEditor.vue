<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";
import { ImagePlus, Sparkles, X } from "lucide-vue-next";
import { team, type Routine, type Scenario, type Task } from "./client";
const props = defineProps<{
  routine: Routine;
  analyze: (r: Routine, note: string, image: string) => Promise<Scenario>;
}>();
const emit = defineEmits<{ cancel: []; saved: [task: Task] }>();
const note = ref(""),
  image = ref(""),
  busy = ref(""),
  error = ref("");
const preview = ref("");
function clearImage() {
  if (preview.value) URL.revokeObjectURL(preview.value);
  preview.value = "";
  image.value = "";
}
function previewFailed() {
  clearImage();
  error.value = "截图预览失败，请重新粘贴或选择图片文件。";
}
const draft = ref<Scenario>();
const fields = {
  symptom: "实际异常",
  precondition: "前置条件与测试数据",
  steps: "复现步骤",
  expected: "预期结果",
};
function manual() {
  draft.value = {
    priority: "P1",
    title: "",
    symptom: note.value.slice(0, 300),
    precondition: "",
    steps: "",
    expected: "",
  };
}
async function act(label: string, fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = label;
  error.value = "";
  try {
    await fn();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = "";
  }
}
function load(file?: File) {
  if (!file || busy.value) return;
  clearImage();
  return act("正在处理截图", async () => {
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 12 * 1024 * 1024
    )
      throw Error("请选择 12 MB 以内的 PNG、JPEG 或 WebP 截图");
    const bitmap = await createImageBitmap(file).catch(() => {
      throw Error("图片无法读取，请重新选择");
    });
    try {
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", 0.88);
      if (data.length > 4194327) throw Error("截图过大，请裁剪后重试");
      const raw = atob(data.split(",")[1]);
      preview.value = URL.createObjectURL(
        new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], {
          type: "image/jpeg",
        }),
      );
      image.value = data;
    } finally {
      bitmap.close();
    }
  });
}
function paste(e: ClipboardEvent) {
  const file = e.clipboardData?.files[0];
  if (!file || draft.value || busy.value) return;
  e.preventDefault();
  load(file);
}
onMounted(() => window.addEventListener("paste", paste));
onUnmounted(() => {
  window.removeEventListener("paste", paste);
  clearImage();
});
async function analyze() {
  draft.value = await props.analyze(props.routine, note.value, image.value);
}
async function save() {
  if (!draft.value) return;
  const task = await team<Task>("triggerRoutine", {
    id: props.routine.id,
    revision: props.routine.revision,
    scenario: draft.value,
  });
  emit("saved", task);
}
</script>
<template>
  <form @submit.prevent="act('正在追加场景', save)">
    <h3>补充场景 · {{ routine.title }}</h3>
    <fieldset :disabled="!!busy">
      <template v-if="!draft">
        <label class="upload"
          ><ImagePlus :size="18" />
          {{ image ? "更换截图" : "选择或粘贴反馈截图"
          }}<input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            @change="
              (e) => {
                const el = e.target as HTMLInputElement;
                load(el.files?.[0]);
                el.value = '';
              }
            "
        /></label>
        <div v-if="image" class="preview">
          <img
            :src="preview"
            @error="previewFailed"
            alt="反馈截图预览"
          /><button type="button" aria-label="移除截图" @click="clearImage">
            <X :size="15" />
          </button>
        </div>
        <label
          >反馈说明<textarea
            rows="4"
            maxlength="1500"
            v-model="note"
            placeholder="可只填文字。例如在运营后台编辑私有角色，确认提交审核时提示 Conflict。"
          />
        </label>
        <small
          >请先遮挡账号、用户内容和凭据。截图和说明将经本机 Runner 交给
          Agent，原图不保存到工作区。</small
        >
        <div class="row">
          <button
            type="button"
            class="primary"
            :disabled="!image && !note.trim()"
            @click="act('Agent 正在整理场景', analyze)"
          >
            <Sparkles :size="16" />AI 提取场景
          </button>
          <button type="button" @click="manual">手动填写</button>
        </div>
      </template>
      <template v-else>
        <label
          >场景名称<input v-model.trim="draft.title" maxlength="80" required
        /></label>
        <label
          >优先级<select v-model="draft.priority">
            <option>P0</option>
            <option>P1</option>
          </select></label
        >
        <label v-for="(label, k) in fields" :key="k"
          >{{ label
          }}<textarea rows="3" v-model="draft[k]" maxlength="300" required />
        </label>
        <small
          >以上文字对团队可见。原用例保留，默认只读。分阶段剧本支持追加一项后台编辑提审，自动复用本次新建剧本，修改简介或开场白后核验并清理。确认后仍需手动开始。</small
        >
        <div class="row">
          <button type="button" @click="draft = undefined">返回</button
          ><button class="primary" type="submit">追加并生成新版用例</button>
        </div>
      </template>
      <button type="button" @click="emit('cancel')">取消</button>
    </fieldset>
    <p v-if="busy" role="status">{{ busy }}…</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </form>
</template>
<style scoped>
fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
  display: grid;
  gap: 12px;
}
h3 {
  margin: 0 0 14px;
  overflow-wrap: anywhere;
}
.upload {
  display: flex;
  position: relative;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 78px;
  border: 1px dashed #ac9efa;
  border-radius: 10px;
  background: #f8f7ff;
  color: var(--p);
  cursor: pointer;
}
.upload input {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
.upload:focus-within {
  outline: 2px solid var(--p);
}
.preview {
  position: relative;
}
img {
  width: 100%;
  max-height: 190px;
  object-fit: contain;
}
.preview button {
  position: absolute;
  top: 4px;
  right: 4px;
}
textarea,
input,
select {
  width: 100%;
  margin-top: 5px;
}
.row {
  flex-wrap: wrap;
}
small {
  line-height: 1.6;
}
[role="alert"] {
  color: #bf2135;
}
</style>
