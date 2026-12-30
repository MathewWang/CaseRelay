<script setup lang="ts">
import { X } from "lucide-vue-next";
import { close } from "../workspace";
defineProps<{ title: string; busy?: boolean }>();
</script>
<template>
  <div class="shade" @click.self="close">
    <div class="drawer" role="dialog" :aria-label="title">
      <div class="head row between">
        <h2>{{ title }}</h2>
        <button class="ghost" aria-label="关闭" @click="close">
          <X :size="20" />
        </button>
      </div>
      <div class="body" :inert="busy"><slot /></div>
      <footer v-if="$slots.footer" class="row" :inert="busy">
        <slot name="footer" />
      </footer>
    </div>
  </div>
</template>
