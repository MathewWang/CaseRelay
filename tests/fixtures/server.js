// Only the model is simulated. Real inspection, validation, persistence and Chrome execution still run.
import { createApp } from "../../src/app.js";
const provider = {
  async connection() {
    return { ok: true, version: "fixture" };
  },
  async invoke(config, prompt, schema) {
    if (schema.properties.label) return { label: "订单看板" };
    if (!schema.properties.steps) return { summary: "已核对失败证据" };
    const steps = [],
      pending = [];
    const add = (site, action, target = "") =>
      steps.push({ caseName: "测试流程", site, action, target, value: "" });
    if (prompt.includes("权限不足"))
      pending.push({
        name: "检查筛选",
        expected: "订单状态筛选",
        needs: "需要访问权限",
      });
    else if (prompt.includes("本月已归档")) {
      add("web", "open");
      add("web", "click", "归档");
      add("web", "see", "本月已归档");
    } else if (prompt.includes("会员中心")) {
      add("web", "open");
      add("web", "click", "查看详情");
      add("web", "see", "已展开");
    } else if (prompt.includes("订单状态筛选")) {
      add("admin", "open");
      add("admin", "see", "订单状态筛选");
    } else throw Error("缺少测试场景");
    return { steps, pending, summary: "本地模拟方案" };
  },
};
const port = Number(process.env.PORT);
const app = createApp({ port, dir: process.env.DATA_DIR, provider });
console.log(await app.listen({ port, host: "127.0.0.1" }));
