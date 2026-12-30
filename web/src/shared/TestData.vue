<script setup lang="ts">
import { scriptRecipe } from "../../../src/domain/script-recipe.js";
import { ShieldCheck } from "lucide-vue-next";
const value = defineModel<string>({ default: "" });
defineProps<{ required?: boolean; staged?: boolean }>();
const example =
  "在 Web 新建剧本，标题使用 {{testData}}，提交公开审核。在运营后台按标题精确查找，只审核该剧本并验证审核结果。回到 Web 将本次剧本设为私密，确认公开列表中已消失。";
</script>
<template>
  <section class="policy">
    <div class="row"><ShieldCheck :size="17" /><b>保护线上用户数据</b></div>
    <p>
      默认只读。需要写入时，仅操作本次新建且能唯一识别的测试记录。无法核实归属时停止。
    </p>
    <label
      >测试数据构造说明 · {{ required ? "必填" : "选填" }}
      <textarea
        v-model="value"
        rows="4"
        maxlength="1000"
        :required="required"
        placeholder="说明在哪个站点创建、如何查找、验证和清理。例如在 Web 创建剧本，去运营后台审核同一剧本。"
      />
    </label>
    <template v-if="staged">
      <button
        type="button"
        @click="value = scriptRecipe"
        :disabled="value === scriptRecipe"
      >
        {{
          value === scriptRecipe ? "已选分阶段剧本审核" : "使用分阶段剧本审核"
        }}
      </button>
      <small
        >需勾选 Web 和运营后台并登录。每次开始会生成 1
        张头像，可能消耗宝石。审核后短暂公开，随后设为私密。修改预设文字将改用通用流程。</small
      >
    </template>
    <button v-if="!value" type="button" @click="value = example">
      填入剧本审核示例
    </button>
    <small
      >目前支持 Web
      新建剧本和跨站审核。请使用测试账号，勾选涉及的站点。说明将交给
      Agent，请勿填写凭据或真实用户信息。</small
    >
  </section>
</template>
<style scoped>
.policy {
  padding: 14px;
  border-radius: 10px;
  border: 1px solid #dedafc;
  background: #f8f7ff;
  margin: 14px 0;
}
.policy .row {
  color: #5042b9;
}
.policy p,
.policy small {
  font-size: 13px;
  line-height: 1.6;
  color: #565d72;
  display: block;
  margin: 7px 0;
}
.policy textarea {
  width: 100%;
  resize: vertical;
  margin-top: 6px;
  line-height: 1.5;
}
.policy button {
  color: var(--p);
  font-size: 13px;
  padding: 5px 9px;
}
</style>
