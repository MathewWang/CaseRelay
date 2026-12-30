<script setup lang="ts">
import type { Notes } from "../types";
defineProps<{ data: Notes }>();
</script>
<template>
  <p v-for="c in data.changes" :key="c.number">
    <b>#{{ c.number }} {{ c.title }}</b
    ><br /><small
      >版本 {{ c.sha.slice(0, 8) }} · 已读取 {{ c.included }}/{{
        c.total
      }}
      个文件{{ c.partial ? " · 部分 Diff 缺失或截断" : "" }} ·
      部署版本未核实</small
    >
  </p>
  <p v-if="data.summary">{{ data.summary }}</p>
  <template v-if="data.pending?.length"
    ><h3>待补充 · {{ data.pending.length }} 项</h3>
    <small>这些用例未计入执行结果。</small>
    <div v-for="c in data.pending" :key="c.name" class="hint">
      <b>{{ c.name }}</b>
      <p>预期　{{ c.expected }}</p>
      <p>还需　{{ c.needs }}</p>
    </div></template
  >
</template>
