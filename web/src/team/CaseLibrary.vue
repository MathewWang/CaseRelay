<script setup lang="ts">
import { onMounted, ref } from "vue";
import { X } from "lucide-vue-next";
import { team, type CaseStep, type Task } from "./client";
import PlanEditor from "./PlanEditor.vue";
type Suite = {
  id: string;
  inputs: CaseStep[];
  sites: string[];
  blind: boolean;
  version: string;
};
const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: []; started: [task: Task]; saved: [] }>();
const modal = ref<HTMLDialogElement>(),
  suite = ref<Suite>(),
  edits = ref<CaseStep[]>(),
  busy = ref(false),
  error = ref(""),
  saved = ref(false);
async function action(kind: "caseSet" | "saveCaseSet" | "runCases") {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const fields = { id: props.id, version: suite.value?.version };
    if (kind === "runCases") {
      const t = await team<Task>(kind, fields);
      modal.value?.close();
      emit("started", t);
    } else {
      suite.value = await team<Suite>(kind, { ...fields, inputs: edits.value });
      edits.value = undefined;
      if (kind === "saveCaseSet") {
        saved.value = true;
        emit("saved");
      }
    }
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  modal.value?.showModal();
  void action("caseSet");
});
</script>
<template>
  <dialog
    ref="modal"
    aria-label="编辑用例"
    @close="emit('close')"
    @cancel="busy && $event.preventDefault()"
  >
    <header>
      <b>编辑用例</b
      ><button
        class="ghost"
        aria-label="关闭用例"
        :disabled="busy"
        @click="modal?.close()"
      >
        <X :size="18" />
      </button>
    </header>
    <section :inert="busy">
      <p>随时增删或调整用例和步骤，保存后下次执行将按新用例运行，历史结果保留。</p>
      <PlanEditor
        v-if="suite"
        :key="suite.version"
        v-model="edits"
        :inputs="suite.inputs"
        :sites="suite.sites"
        :blind="suite.blind"
      />
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else-if="saved && !edits" role="status">已保存，尚未执行。</p>
    </section>
    <footer>
      <button :disabled="busy" @click="modal?.close()">
        {{ edits ? "放弃修改" : "关闭" }}
      </button>
      <button
        v-if="edits"
        class="primary"
        :disabled="busy || !edits.length"
        @click="action('saveCaseSet')"
      >
        保存用例
      </button>
      <button
        v-else-if="suite"
        class="primary"
        :disabled="busy"
        @click="action('runCases')"
      >
        {{
          suite.inputs[0].action === "stage"
            ? "开始测试 · 生成 1 张头像"
            : "开始测试"
        }}
      </button>
    </footer>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(640px, 94vw);
  padding: 0;
  border: 1px solid #dee3f0;
  border-radius: 16px;
  color: #191e35;
  box-sizing: border-box;
}
dialog::backdrop {
  background: #15183166;
}
header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 14px 22px;
  border-bottom: 1px solid #eef0f8;
}
section {
  padding: 0 22px 18px;
  max-height: 60dvh;
  overflow: auto;
}
footer {
  border-top: 1px solid #eef0f8;
  justify-content: flex-end;
}
p {
  color: #66718b;
  font-size: 13px;
}
[role="alert"] {
  color: #b92843;
}
[role="status"] {
  color: #087855;
}
</style>
