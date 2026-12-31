<script setup lang="ts">
import { color } from "../workspace";
import type { Run } from "../types";
defineProps<{ run: Run }>();
const names = {
  passed: "已通过",
  completed: "已完成",
  running: "执行中",
  queued: "排队中",
  waiting: "待确认",
  confirmed: "已确认",
  failed: "有失败",
  blocked: "已阻塞",
  partial: "部分已测",
};
</script>
<template>
  <span
    class="tag"
    :style="{ color: color(run), background: color(run) + '10' }"
    >{{ names[run.status] }}</span
  >
</template>
