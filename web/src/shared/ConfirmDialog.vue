<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from "vue";
import { AlertTriangle, MonitorOff, X } from "lucide-vue-next";
import { confirmation } from "./confirmation";

const modal = ref<HTMLDialogElement>();
watch(
  confirmation,
  (request) => {
    if (request) modal.value?.showModal();
  },
  { flush: "post" },
);

function finish(accepted: boolean) {
  const request = confirmation.value;
  if (!request) return;
  modal.value?.close();
  confirmation.value = undefined;
  request.resolve(accepted);
}
onBeforeUnmount(() => finish(false));
</script>
<template>
  <dialog
    v-if="confirmation"
    ref="modal"
    aria-labelledby="confirmation-title"
    aria-describedby="confirmation-message"
    @keydown.esc.stop
    @cancel.prevent="finish(false)"
  >
    <div class="row">
      <span class="icon">
        <component
          :is="confirmation.items ? MonitorOff : AlertTriangle"
          :size="20"
        />
      </span>
      <h2 class="grow" id="confirmation-title">{{ confirmation.title }}</h2>
      <button class="ghost" aria-label="关闭确认框" @click="finish(false)">
        <X :size="18" />
      </button>
    </div>
    <div v-if="confirmation.subject" class="subject">
      <b>{{ confirmation.subject }}</b>
      <ul v-if="confirmation.items?.length">
        <li v-for="(item, index) in confirmation.items" :key="index">
          {{ item }}
        </li>
      </ul>
    </div>
    <p id="confirmation-message">{{ confirmation.message }}</p>
    <p v-if="confirmation.hint" class="tip">{{ confirmation.hint }}</p>
    <div class="row actions">
      <button autofocus @click="finish(false)">取消</button>
      <button class="danger" @click="finish(true)">
        {{ confirmation.action }}
      </button>
    </div>
  </dialog>
</template>
<style scoped>
dialog {
  width: min(444px, calc(100vw - 28px));
  max-height: calc(100dvh - 32px);
  padding: clamp(18px, 5vw, 24px);
  border: 0;
  border-radius: 18px;
  color: inherit;
  box-shadow: 0 20px 72px #16172e35;
  overflow-wrap: anywhere;
}
dialog::backdrop {
  background: rgba(20, 24, 46, 0.32);
  backdrop-filter: blur(2px);
}
.icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  color: #bd3046;
  background: #fff0f2;
}
h2 {
  margin: 0;
  font-size: 18px;
  line-height: 1.4;
}
.ghost {
  padding: 6px;
  color: var(--m);
}
.subject {
  margin-top: 18px;
  padding: 12px 14px;
  border-radius: 10px;
  background: #f7f8fc;
}
ul {
  margin: 6px 0 0;
  list-style: none;
  padding: 0;
  max-height: 128px;
  overflow: auto;
  color: #545d72;
  font-size: 13px;
}
li + li {
  margin-top: 4px;
}
p {
  margin: 16px 0 0;
  color: #454d65;
  line-height: 1.65;
}
.tip {
  margin-top: 8px;
  color: #656e88;
  font-size: 13px;
}
.actions {
  margin-top: 24px;
  justify-content: flex-end;
}
.actions button {
  min-width: 82px;
}
.danger {
  background: #c33247;
  color: white;
  border-color: transparent;
}
.danger:hover {
  background: #a72739;
}
</style>
