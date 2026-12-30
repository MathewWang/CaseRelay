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
    <a v-if="entry.shot" :href="url" target="_blank"
      ><img :src="url" :alt="label"
    /></a>
  </details>
</template>
