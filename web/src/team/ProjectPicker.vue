<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from "vue";
import {
  Settings2,
  FolderKanban,
  ChevronDown,
  Check,
  Plus,
} from "lucide-vue-next";
import type { ProjectOption } from "./projects";
const props = defineProps<{
  items: ProjectOption[];
  selected: string;
  busy: boolean;
  canManage: boolean;
}>();
const emit = defineEmits<{ pick: [key: string]; create: []; settings: [] }>();
const current = computed(() =>
  props.items.find((p) => p.key === props.selected),
);
const open = ref(false);
const button = ref<HTMLButtonElement>();
const picker = ref<HTMLElement>();
function outside(event: Event) {
  if (!picker.value?.contains(event.target as Node)) open.value = false;
}
onMounted(() => {
  document.addEventListener("pointerdown", outside);
  document.addEventListener("focusin", outside);
});
onUnmounted(() => {
  document.removeEventListener("pointerdown", outside);
  document.removeEventListener("focusin", outside);
});
function close() {
  open.value = false;
  button.value?.focus();
}
</script>
<template>
  <div class="picker" @keydown.esc.stop="close" ref="picker">
    <button
      ref="button"
      class="toggle"
      :disabled="busy"
      :aria-expanded="open"
      :title="current?.name"
      aria-label="切换项目"
      @click="open = !open"
    >
      <FolderKanban :size="17" /><span>{{ current?.name || "选择项目" }}</span
      ><ChevronDown :size="15" />
    </button>
    <div v-if="open" class="menu">
      <div class="choices">
        <button
          v-for="p in items"
          :key="p.key"
          :aria-pressed="p.key === selected"
          @click="
            close();
            if (p.key !== selected) emit('pick', p.key);
          "
        >
          <span
            >{{ p.name }}<small v-if="p.archived"> · 已解除关联</small
            ><small
              v-if="items.some((q) => q.key !== p.key && q.name === p.name)"
            >
              · {{ p.owner }} {{ p.key.split("/")[0].slice(0, 6) }}/{{
                p.key.split("/")[1].slice(0, 6)
              }}</small
            ></span
          ><Check v-if="p.key === selected" :size="16" />
        </button>
      </div>
      <button
        v-if="canManage && current"
        class="create settings"
        @click="
          close();
          emit('settings');
        "
      >
        <Settings2 :size="16" />项目设置与登录
      </button>
      <button
        class="create"
        @click="
          close();
          emit('create');
        "
      >
        <Plus :size="16" />创建项目
      </button>
    </div>
  </div>
</template>
<style scoped>
.picker {
  position: relative;
  max-width: 100%;
}
.toggle {
  padding: 7px 11px;
  max-width: min(280px, 75vw);
  color: #4436bd;
  background: #f4f2ff;
  border-color: #e3dfff;
}
.toggle span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
svg {
  flex: none;
}
.menu {
  position: absolute;
  top: calc(100% + 7px);
  left: 0;
  z-index: 6;
  width: min(300px, 85vw);
  background: white;
  border: 1px solid var(--l);
  box-shadow: 0 10px 32px #1917471a;
  padding: 6px;
  border-radius: 12px;
}
.choices {
  max-height: 44vh;
  overflow: auto;
}
.menu button {
  width: 100%;
  justify-content: space-between;
  border: 0;
  text-align: left;
  overflow-wrap: anywhere;
  white-space: normal;
  padding: 10px;
}
.menu button:hover,
.menu button[aria-pressed="true"] {
  background: #f4f2ff;
  color: var(--p);
}
.menu .settings {
  border-top: 1px solid var(--l);
  margin-top: 5px;
}
.menu .create {
  justify-content: flex-start;
  color: var(--p);
}
@media (max-width: 640px) {
  .menu {
    width: min(270px, 85vw);
  }
}
</style>
