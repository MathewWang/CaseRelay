<script setup lang="ts">
import { computed } from "vue";
import { state } from "../workspace";
import type { Evidence } from "../types";
const props = defineProps<{ entry?: Evidence; label: string }>();
const url = computed(
  () => "/" + props.entry?.shot + "?project=" + state.value.id,
);
</script>
<template>
  <div v-if="!entry || entry.skipped" class="item">
    <div>
      <b>{{ label }}</b
      ><br /><small>{{ entry?.error || "未执行" }}</small>
    </div>
  </div>
  <details v-else :open="!entry.ok">
    <summary :style="{ color: entry.ok ? '#09805a' : '#bf3652' }">
      {{ entry.ok ? "通过" : entry.category || "失败" }}　{{ label }}
    </summary>
    <p v-if="entry.error" class="hint err">{{ entry.error }}</p>
    <div
      v-if="
        entry.diagnostics?.networkErrors?.length ||
        entry.diagnostics?.consoleErrors?.length
      "
      class="hint"
    >
      <template v-if="entry.diagnostics?.networkErrors?.length">
        <b>接口异常</b>
        <div v-for="(n, i) in entry.diagnostics.networkErrors" :key="'n' + i">
          <small>{{ n }}</small>
        </div>
      </template>
      <template v-if="entry.diagnostics?.consoleErrors?.length">
        <b>控制台报错</b>
        <div v-for="(c, i) in entry.diagnostics.consoleErrors" :key="'c' + i">
          <small>{{ c }}</small>
        </div>
      </template>
    </div>
    <a v-if="entry.shot" :href="url" target="_blank"
      ><img :src="url" :alt="label"
    /></a>
  </details>
</template>
