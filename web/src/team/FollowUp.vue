<script setup lang="ts">
import { computed, ref } from "vue";
import { scriptRecipe } from "../../../src/domain/script-recipe.js";
import { discoveryItem } from "../../../src/domain/discovery.js";
import SkipDialog from "./SkipDialog.vue";
import type { Task } from "./client";
const props = defineProps<{ task: Task; owner: boolean }>();
const emit = defineEmits<{
  open: [id: string];
  resolve: [action: string, index: number, note: string];
}>();
const notes = ref<Record<number, string>>({});
const editing = ref<number>();
const example = (name: string) =>
  /角色|发现页/.test(name)
    ? "例：Web → 发现页 → 测试角色卡片。打开后应看到「开始聊天」。"
    : /后台|Opr|管理|分析/.test(name)
      ? "例：运营后台 → 用户管理。进入后应看到「用户 ID」列和搜索框。"
      : "例：首页 → 活动列表 → 测试活动。打开后应看到「活动详情」。";
const selected = ref<number>();
const items = computed(() => props.task.report?.pending || []);
const canAct = computed(
  () =>
    props.owner &&
    !props.task.parentId &&
    ["partial", "blocked", "failed"].includes(props.task.status),
);
const activity: Record<string, string> = {
  queued: "补测排队中",
  planning: "正在生成补测用例",
  review: "补测用例待确认",
  confirmed: "补测待开始",
  approved: "补测等待执行",
  running: "补测执行中",
};
const outcomes: Record<string, string> = {
  passed: "补测通过",
  failed: "补测失败",
  skipped: "已跳过",
  blocked: "上次补测未能执行",
  cancelled: "补测已取消",
  partial: "上次补测未覆盖全部步骤",
};
const final = (result?: string) =>
  ["passed", "failed", "skipped"].includes(result || "");
const left = computed(() => items.value.filter((i) => !final(i.result)).length);
const targets = computed(() =>
  items.value.filter(
    (item, i) =>
      !final(item.result) && (selected.value === -1 || selected.value === i),
  ),
);
function confirmSkip(note: string) {
  const index = selected.value;
  if (index === undefined) return;
  selected.value = undefined;
  emit("resolve", index === -1 ? "finish" : "skipPending", index, note);
}
</script>
<template>
  <button v-if="task.parentId" @click="emit('open', task.parentId)">
    返回原任务
  </button>
  <details
    v-if="items.length"
    :open="canAct || task.status === 'completed' || !!task.parentId"
  >
    <summary>{{ left ? "待补充 " + left + " 项" : "补测与跳过记录" }}</summary>
    <div v-if="left" class="guide">
      <b>这些场景还没测完</b>
      <p v-if="task.parentId">返回原任务，补充缺少的信息或跳过这项。</p>
      <p v-else-if="canAct && task.dataPlan === scriptRecipe">
        原有剧本流程的执行结果已保留。以下额外场景未执行，跳过后也不会计入通过数。
      </p>
      <p v-else-if="canAct">
        只处理你选的这一项，保留其他结果。补测会先生成用例，等你确认并点击「开始测试」后才执行。跳过会记录为未执行。
      </p>
      <p v-else-if="!owner">由发起人补充信息或跳过，其他成员可以查看进度。</p>
      <p v-else-if="['review', 'confirmed'].includes(task.status)">
        先确认已有用例并开始测试。运行结束后再逐项处理，这些场景不影响本次执行。
      </p>
      <p v-else>已有用例执行结束后，可逐项处理。</p>
    </div>
    <article v-for="(item, i) in items" :key="i">
      <b>{{ item.name }}</b>
      <p v-if="item.expected"><span>要验证什么</span>{{ item.expected }}</p>
      <p
        v-if="
          item.needs &&
          !final(item.result) &&
          !item.active &&
          !discoveryItem(task, item)
        "
        class="needs"
      >
        <span>还缺什么</span>{{ item.needs }}
      </p>
      <strong v-if="item.result">{{
        item.active
          ? activity[item.result] || "补测进行中"
          : outcomes[item.result]
      }}</strong>
      <p
        v-if="
          item.note && !(item.result === 'blocked' && discoveryItem(task, item))
        "
      >
        {{ item.note }}
      </p>
      <button v-if="item.childId" @click="emit('open', item.childId)">
        {{
          item.active
            ? item.result === "review"
              ? "查看并确认补测用例"
              : item.result === "confirmed"
                ? "查看并开始补测"
                : "查看补测进度"
            : "查看上次补测"
        }}
      </button>
      <template v-if="canAct && !item.active && !final(item.result)">
        <template v-if="task.dataPlan === scriptRecipe">
          <p>
            分阶段剧本流程无法单独补跑这一项。可点击「跳过此项」，在原因中记录人工核验结果或暂时无法验证的原因。
          </p>
          <button @click="selected = i">跳过此项</button>
        </template>
        <template v-else-if="discoveryItem(task, item) && editing !== i">
          <p>
            无需提供角色名。补测会等待列表加载，打开一张角色卡片，核对详情链接、标题和简介。
          </p>
          <div class="row">
            <button
              class="primary"
              @click="emit('resolve', 'supplement', i, '')"
            >
              生成角色补测用例
            </button>
            <button @click="editing = i">指定其他路径</button>
            <button @click="selected = i">跳过此项</button>
          </div>
        </template>
        <template v-else>
          <p
            class="tip"
            v-if="item.result === 'blocked' || item.result === 'partial'"
          >
            建议补充页面入口和可见文字。若刚完成登录或准备好数据，也可让 Agent
            重新查找。
          </p>
          <div v-if="editing !== i" class="row">
            <button class="primary" @click="editing = i">补充信息</button>
            <button @click="emit('resolve', 'supplement', i, '')">
              {{ item.childId ? "重新自动查找" : "让 Agent 自动查找" }}
            </button>
            <button @click="selected = i">跳过此项</button>
          </div>
          <div v-else class="editor">
            <label
              >怎么进入页面，看到什么算通过？
              <textarea
                rows="3"
                maxlength="180"
                v-model="notes[i]"
                :placeholder="example(item.name)"
              ></textarea>
            </label>
            <small
              >填写你知道的部分即可。内容对团队和本机 Agent
              可见，请勿填写密码、验证码或密钥。</small
            >
            <div class="row">
              <button
                class="primary"
                :disabled="!notes[i]?.trim()"
                @click="
                  editing = undefined;
                  emit('resolve', 'supplement', i, notes[i].trim());
                "
              >
                生成补测用例
              </button>
              <button @click="editing = undefined">返回</button>
            </div>
          </div>
        </template>
      </template>
    </article>
  </details>
  <button
    v-if="canAct && !items.some((i) => i.active)"
    class="finish"
    @click="selected = -1"
  >
    {{ left ? "跳过剩余项并完成" : "结束任务并保留结果" }}
  </button>
  <SkipDialog
    v-if="
      canAct &&
      selected !== undefined &&
      (selected === -1
        ? !items.some((i) => i.active)
        : targets.length && !targets[0].active)
    "
    :names="targets.map((i) => i.name)"
    :finish="selected === -1"
    :last="left === 1"
    @cancel="selected = undefined"
    @confirm="confirmSkip"
  />
  <p v-if="task.finishNote">结束原因 · {{ task.finishNote }}</p>
</template>
<style scoped>
summary {
  cursor: pointer;
  font-weight: 600;
}
article {
  padding: 14px;
  border: 1px solid var(--l);
  border-radius: 10px;
  margin: 12px 0;
  overflow-wrap: anywhere;
}
article p {
  margin: 8px 0;
}
article strong {
  display: block;
  color: var(--p);
  margin: 8px 0;
}
textarea {
  width: 100%;
  margin: 10px 0;
}
.finish {
  margin: 14px 0;
  color: var(--m);
}
.guide,
.editor {
  padding: 12px 14px;
  border-radius: 10px;
  background: #f6f5ff;
  margin-top: 12px;
  line-height: 1.6;
}
.guide p {
  margin: 4px 0 0;
}
article p span {
  display: block;
  color: var(--m);
  font-size: 12px;
  margin-bottom: 3px;
  font-weight: 600;
}
article .needs span {
  color: #965500;
}
article p {
  line-height: 1.55;
}
article .row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}
article .tip,
small {
  font-size: 13px;
  color: var(--m);
}
.editor textarea {
  background: white;
}
</style>
