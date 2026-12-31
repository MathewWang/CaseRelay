<script setup lang="ts">
import { computed, ref } from "vue";
import { editScene, scriptRecipe } from "../../../src/domain/script-recipe.js";
import { discoveryItem } from "../../../src/domain/discovery.js";
import CaseRecord from "./CaseRecord.vue";
import SkipDialog from "./SkipDialog.vue";
import type { Task } from "./client";
const props = defineProps<{
  task: Task;
  owner: boolean;
  labels: Record<string, string>;
  images: Record<number, string>;
}>();
const emit = defineEmits<{
  chat: [index: number];
  image: [index: number];
  open: [id: string];
  resolve: [action: string, index: number, note: string];
}>();
const notes = ref<Record<number, string>>({});
const manual = ref<number>();
const evidence = ref<Record<number, string>>({});
const quick = "页面正常加载就行";
const selected = ref<number>();
const items = computed(() => props.task.report?.pending || []);
const canAct = computed(
  () =>
    props.owner &&
    !props.task.parentId &&
    (["partial", "blocked", "failed"].includes(props.task.status) ||
      (props.task.status === "completed" && !!props.task.remaining)),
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
const rows = computed(() => {
  const cases = props.task.report?.cases || [];
  const linked = new Set(items.value.map((i) => i.caseIndex));
  const pending = items.value.map((item, i) => ({
    item,
    i,
    c: item.caseIndex === undefined ? undefined : cases[item.caseIndex],
  }));
  const original = cases.flatMap((c, n) =>
    linked.has(n) ? [] : [{ c, item: undefined, i: -1 - n }],
  );
  const priority = (r: (typeof pending)[number]) =>
    r.item.active
      ? r.item.result === "review"
        ? 0
        : r.item.result === "confirmed"
          ? 1
          : 2
      : final(r.item.result)
        ? 4
        : 3;
  return [...pending.sort((a, b) => priority(a) - priority(b)), ...original];
});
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
  <section v-if="rows.length">
    <h3>
      {{
        left
          ? canAct
            ? "下一步 · 还有 " + left + " 项未完成"
            : "未完成 " + left + " 项"
          : "用例结果"
      }}
    </h3>
    <p v-if="left && !canAct">
      {{
        task.parentId
          ? "请返回原任务继续。"
          : !owner
            ? "由发起人操作。"
            : "这些场景暂未覆盖，已有用例可先执行。"
      }}
    </p>
    <article v-for="{ item, i, c } in rows" :key="i">
      <div class="caseHead">
        <b>{{ item?.name || c?.name }}</b>
        <span
          v-if="c?.finalStatus === 'failed' && final(item?.result)"
          class="pill failed"
          >验证失败</span
        >
        <span v-else-if="item" class="pill" :class="item.result || 'review'">{{
          item.manual
            ? item.result === "passed"
              ? "人工通过"
              : "人工失败"
            : item.active
              ? activity[item.result!] || "补测进行中"
              : outcomes[item.result!] ||
                (item.original
                  ? "待重测"
                  : editScene(task, item)
                    ? "可自动补测"
                    : "待补充测试条件")
        }}</span>
        <span v-else-if="c" class="pill" :class="c.status">{{
          c.status === "passed"
            ? c.attempts > 1
              ? "重试通过"
              : "首次通过"
            : labels[c.status] || c.status
        }}</span>
      </div>
      <p
        v-if="
          c?.finalStatus === 'failed' &&
          (item?.result === 'skipped' || (item?.limited && final(item.result)))
        "
      >
        原验证失败仍保留，本次未完整复验。
      </p>
      <p
        v-if="
          item?.result === 'skipped' || (item?.limited && final(item.result))
        "
        class="tip"
      >
        {{ item.note }}
      </p>
      <p v-if="item?.manual">{{ item.verifiedBy }} · {{ item.note }}</p>
      <p v-else-if="item?.result === 'failed'">{{ item.note }}</p>
      <p v-if="!item && c?.reason && c.status !== 'passed'">{{ c.reason }}</p>
      <template v-if="item && !final(item.result)">
        <button
          v-if="item.active && item.childId"
          class="primary"
          @click="emit('open', item.childId)"
        >
          {{
            item.result === "review"
              ? "查看并确认补测用例"
              : item.result === "confirmed"
                ? "查看并开始补测"
                : "查看补测进度"
          }}
        </button>
        <button class="ghost quick" @click="emit('chat', i)">
          与 Agent 沟通
        </button>
        <template v-if="!item.active">
          <p v-if="item.original" class="tip">
            原用例{{ item.original === "blocked" ? "未完成" : "验证失败" }} ·
            {{ item.needs }}。{{
              item.original === "failed"
                ? "跳过或仅验证加载会保留原失败。"
                : "补测或跳过后更新此项。 "
            }}
          </p>
          <p v-if="item.expected && !item.original">
            <span>要验证什么</span>{{ item.expected }}
          </p>
          <details
            v-if="
              item.needs &&
              !editScene(task, item) &&
              !item.original &&
              !final(item.result) &&
              !item.active &&
              !discoveryItem(task, item)
            "
            class="needs"
          >
            <summary>查看原来缺少的条件</summary>
            {{ item.needs }}
          </details>
          <p v-if="item.note && !discoveryItem(task, item)">{{ item.note }}</p>
          <template v-if="canAct && !item.active && !final(item.result)">
            <template v-if="task.dataPlan === scriptRecipe">
              <div class="editor" v-if="editScene(task, item)">
                <b>自动补测 · 只操作新建剧本</b>
                <p>
                  自动创建并审核独立剧本，后台修改{{
                    editScene(task, item) === "opening" ? "开场白" : "简介"
                  }}后提审一次，检查冲突和新增版本，再设为私密。
                </p>
                <p class="tip">
                  生成方案不消耗头像额度。确认并手动开始后生成 1
                  张头像，剧本会短暂公开。
                </p>
                <button
                  class="primary"
                  @click="emit('resolve', 'supplement', i, '')"
                >
                  生成自动补测用例
                </button>
              </div>
              <p v-else>
                暂时无法安全执行此操作。可以人工记录结果，或跳过并保留未测试标记。
              </p>
              <button @click="selected = i">跳过此项</button>
            </template>
            <div v-else class="editor">
              <p class="tip">
                先生成补测用例，确认后再手动开始。跳过会记录为未执行。
              </p>
              <label
                >这次想怎么测？
                <textarea
                  rows="2"
                  maxlength="160"
                  v-model="notes[i]"
                  placeholder="说一句就行，例如：页面正常加载就行"
                ></textarea>
              </label>
              <button
                v-if="!task.dataPlan"
                class="quick"
                type="button"
                @click="notes[i] = quick"
              >
                只检查页面正常加载
              </button>
              <p class="tip" v-if="!task.dataPlan">
                不用逐页填文案。仅检查加载时，会排除空白、持续加载和常见报错，不核对业务数据。
              </p>
              <small
                >说明对团队和本机 Agent
                可见，请勿填写密码、验证码或密钥。</small
              >
              <div class="row">
                <button
                  v-if="notes[i]?.trim()"
                  class="primary"
                  @click="emit('resolve', 'supplement', i, notes[i].trim())"
                >
                  生成补测用例
                </button>
                <button
                  v-else
                  class="primary"
                  @click="emit('resolve', 'supplement', i, '')"
                >
                  {{
                    item.original
                      ? "重测原用例"
                      : discoveryItem(task, item)
                        ? "生成角色补测用例"
                        : item.childId
                          ? "重新自动查找"
                          : "让 Agent 自动查找"
                  }}
                </button>
                <button @click="selected = i">跳过此项</button>
              </div>
            </div>
            <template v-if="!item.original">
              <button
                class="ghost quick"
                @click="manual = manual === i ? undefined : i"
              >
                人工核验
              </button>
              <div v-if="manual === i" class="editor">
                <label
                  >核验依据<textarea
                    v-model="evidence[i]"
                    maxlength="180"
                    rows="2"
                    placeholder="记录实际结果，团队可见。请勿填写密码或验证码。"
                  ></textarea>
                </label>
                <div class="row">
                  <button
                    v-for="(label, action) in {
                      manualPass: '记录为通过',
                      manualFail: '记录为失败',
                    }"
                    :key="action"
                    :disabled="!evidence[i]?.trim()"
                    @click="emit('resolve', action, i, evidence[i].trim())"
                  >
                    {{ label }}
                  </button>
                </div>
              </div></template
            >
          </template>
        </template></template
      >
      <CaseRecord
        :task="task"
        :c="c"
        :index="i"
        :labels="labels"
        :images="images"
        @open="(id) => emit('open', id)"
        @image="(idx) => emit('image', idx)"
      />
    </article>
  </section>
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
.caseHead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
article:has(.primary) {
  border-color: #cec9fc;
}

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

textarea {
  width: 100%;
  margin: 10px 0;
}
.finish {
  margin: 14px 0;
  color: var(--m);
}
.editor {
  padding: 12px 14px;
  border-radius: 10px;
  background: #f6f5ff;
  margin-top: 12px;
  line-height: 1.6;
}

article p span {
  display: block;
  color: var(--m);
  font-size: 12px;
  margin-bottom: 3px;
  font-weight: 600;
}
article .needs {
  margin: 8px 0;
  font-size: 13px;
}
.quick {
  color: var(--p);
  height: auto;
  white-space: normal;
}
article .needs summary {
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
