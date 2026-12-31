<script setup lang="ts">
import { ChevronRight } from "lucide-vue-next";
import { caseRows, final } from "./caseRows";
import { computed, ref, watch } from "vue";
import { editScene, scriptRecipe } from "../../../src/domain/script-recipe.js";
import { discoveryItem } from "../../../src/domain/discovery.js";
import CaseShare from "./CaseShare.vue";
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
const expanded = ref<number>();
const priority = (name: string) => name.match(/^\[(P[0-9])\]/)?.[1];
const cleanName = (name: string) =>
  name.replace(/^\[P[0-9]\]\s*/, "").replace(/^补充 \d+ · /, "");
const left = computed(() => items.value.filter((i) => !final(i.result)).length);
const targets = computed(() =>
  items.value.filter(
    (item, i) =>
      !final(item.result) && (selected.value === -1 || selected.value === i),
  ),
);
const rows = computed(() =>
  caseRows(props.task, props.labels).filter(
    (row) =>
      !(
        props.owner &&
        props.task.status === "review" &&
        props.task.report?.inputs?.length &&
        row.steps
      ),
  ),
);
const live = computed(() => {
  if (props.task.status !== "running") return null;
  const text = props.task.progress || "";
  const m = text.match(/第\s*(\d+)\s*\/\s*(\d+)\s*步/);
  if (!m) return null;
  const step = Number(m[1]);
  const withSteps = rows.value.filter((r) => r.steps?.length);
  if (!withSteps.length) return null;
  const matched =
    withSteps.length === 1
      ? withSteps[0]
      : withSteps.find(
          (r) =>
            text.startsWith(r.name + " · ") ||
            text.startsWith(cleanName(r.name) + " · "),
        );
  return matched ? { row: matched.i, step } : null;
});
watch(
  () => [props.task.status, live.value?.row, rows.value.length] as const,
  ([status, activeRow]) => {
    if (activeRow !== undefined) expanded.value = activeRow;
    else if (
      ["approved", "running"].includes(status) &&
      expanded.value === undefined &&
      rows.value.length === 1
    )
      expanded.value = rows.value[0].i;
  },
  { immediate: true },
);
function stepState(rowIndex: number, stepIndex: number) {
  if (!live.value || live.value.row !== rowIndex) return "";
  if (stepIndex + 1 === live.value.step) return "step-active";
  if (stepIndex + 1 < live.value.step) return "step-done";
  return "step-pending";
}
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
  <div class="cases" v-if="rows.length">
    <article v-for="{ item, i, c, name, status, text, steps } in rows" :key="i">
      <button
        class="caseHead"
        :aria-expanded="expanded === i"
        @click="expanded = expanded === i ? undefined : i"
      >
        <span v-if="priority(name)" class="priority">{{ priority(name) }}</span>
        <span class="name">{{ cleanName(name) }}</span>
        <span class="outcome" :class="status">{{ text }}</span>
        <ChevronRight :size="15" />
      </button>
      <div class="contents" v-if="expanded === i">
        <CaseShare
          v-if="
            !steps &&
            (c || item?.result) &&
            !item?.active &&
            ['passed', 'failed', 'blocked', 'partial', 'completed'].includes(
              task.status,
            )
          "
          :key="[task.id, i, status, item?.childId].join('/')"
          :owner="owner"
          :task-id="task.id"
          :case-ref="
            i < 0
              ? 'c' + (-1 - i)
              : item?.caseIndex !== undefined
                ? 'c' + item.caseIndex
                : 'p' + i
          "
          :failed="['failed', 'blocked'].includes(status)"
        />
        <ol v-if="steps">
          <li
            v-for="(step, n) in steps"
            :key="n"
            :class="stepState(i, n)"
          >
            <span>{{ step }}</span>
            <em v-if="stepState(i, n) === 'step-active'" class="stepTag"
              >执行中</em
            >
            <em v-else-if="stepState(i, n) === 'step-done'" class="stepDone"
              >✓</em
            >
          </li>
        </ol>
        <p v-if="item && !final(item.result) && !canAct" class="tip">
          {{
            task.parentId
              ? "返回原任务继续处理。"
              : !owner
                ? "由发起人处理。"
                : "已有用例可先执行，结束后再补测。"
          }}
        </p>
        <p
          v-if="
            c?.finalStatus === 'failed' &&
            (item?.result === 'skipped' ||
              (item?.limited && final(item.result)))
          "
        >
          原验证失败仍保留，本次未完整复验。
        </p>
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
            <p v-if="item.note && !discoveryItem(task, item)">
              {{ item.note }}
            </p>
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
          v-if="!steps"
          :task="task"
          :c="c"
          :index="i"
          :labels="labels"
          :images="images"
          @open="(id) => emit('open', id)"
          @image="(idx) => emit('image', idx)"
        />
      </div>
    </article>
  </div>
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
</template>
<style scoped>
.cases {
  border: 1px solid var(--l);
  border-radius: 12px;
  overflow: hidden;
  margin-top: 22px;
}
article + article {
  border-top: 1px solid var(--l);
}
.caseHead {
  padding: 16px 13px;
  min-height: 62px;
  gap: 10px;
  width: 100%;
  border: none;
  border-radius: 0;
  white-space: normal;
  text-align: left;
}
.caseHead:focus-visible {
  outline-offset: -3px;
}
.caseHead[aria-expanded="true"] {
  background: #f7f7fc;
}
.caseHead svg {
  color: var(--m);
}
.caseHead[aria-expanded="true"] svg {
  transform: rotate(90deg);
}
.name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-weight: 550;
}
.priority {
  font-size: 11px;
  letter-spacing: 0.03em;
  font-weight: 650;
  background: #f0f1f7;
  color: #5a6276;
  border-radius: 5px;
  padding: 2px 6px;
}
.outcome {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 20px;
  padding: 3px 9px;
  white-space: nowrap;
  font-weight: 550;
  font-size: 12px;
  color: #5e6677;
  background: #f0f1f5;
}
.outcome:before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.passed,
.completed {
  background: #e4f8ef;
  color: #08724f;
}
.failed {
  background: #fff0f1;
  color: #b82337;
}
.review,
.blocked,
.partial {
  background: #fff4da;
  color: #935108;
}
.running,
.planning,
.approved,
.confirmed,
.queued {
  background: #efedff;
  color: #533ac4;
}
.contents {
  padding: 12px 16px;
  overflow-wrap: anywhere;
}
ol {
  margin: 0;
  padding-left: 20px;
  line-height: 1.9;
}
ol li {
  padding: 3px 8px;
  border-radius: 6px;
  transition: background 0.2s ease, color 0.2s ease;
}
ol li.step-active {
  background: #f1eeff;
  color: var(--p);
  font-weight: 600;
}
ol li.step-done {
  color: #09805a;
}
ol li.step-pending {
  color: var(--m);
}
.stepTag {
  font-style: normal;
  font-size: 11px;
  margin-left: 8px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--p);
  color: #fff;
  font-weight: 500;
}
.stepDone {
  font-style: normal;
  margin-left: 6px;
  font-size: 12px;
  font-weight: 600;
}
@media (max-width: 440px) {
  .caseHead {
    padding: 13px 9px;
    gap: 6px;
  }
  .contents {
    padding: 10px;
  }
  .outcome {
    padding: 3px 6px;
  }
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
