import { clean } from "./conversation.mjs";
import { scriptRecipe, editScene } from "../src/domain/script-recipe.js";
import { discoveryItem } from "../src/domain/discovery.js";
import {
  actionable,
  present,
  loadScope,
  finalItem,
  summarize,
} from "./followup.mjs";
import { randomUUID } from "node:crypto";
import { check, short } from "./rules.mjs";
import { get } from "./store.mjs";
import { put } from "./task-write.mjs";
async function resolveItem(user, name, b) {
  const old = await get("tasks", b.id);
  check(
    old &&
      old.owner === user &&
      !old.parentId &&
      ["partial", "failed", "blocked", "completed"].includes(old.status),
    "当前任务不可补测",
  );
  const next = structuredClone(actionable(old));
  next.report ??= {};
  const items = (next.report.pending ??= []);
  const item = items[b.index];
  const note = clean(b.note, 180);
  if (b.action === "finish") {
    check(!items.some((i) => i.active), "请先完成或取消正在进行的补测");
    check(note, "请填写结束原因");
    for (const i of items)
      if (!finalItem(i)) Object.assign(i, { result: "skipped", note });
    next.finishNote = note;
  } else {
    check(
      Number.isInteger(b.index) && item && !item.active && !finalItem(item),
      "此项已处理，请刷新",
    );
    if (b.action === "supplement") {
      const scriptCheck = editScene(old, item);
      check(
        old.dataPlan !== scriptRecipe || scriptCheck,
        "该场景没有可安全执行的编辑提审路径，请人工核验",
      );
      const d = await get("devices", old.device);
      const target = (d?.projects || [d]).find(
        (p) => p && p.projectId === old.projectId,
      );
      check(
        d?.owner === user &&
          target &&
          old.sites.every((s) => target.sites.includes(s)),
        "原设备已解绑，请重新关联或跳过该项",
      );
      const { device, project, projectId, pr, sites } = old;
      const id = Date.now() + "-" + randomUUID();
      const task = {
        id,
        parentId: old.id,
        scriptCheck,
        scriptNote: scriptCheck ? note : undefined,
        retryIndex: !note ? item.caseIndex : undefined,
        loadScope: loadScope(old, item, note),
        discovery: !note && discoveryItem(old, item),
        dataPlan: old.dataPlan,
        readOnlyBlind:
          old.readOnlyBlind || (!old.pr && !old.routineId && !old.dataPlan),
        itemIndex: b.index,
        created: Date.now(),
        owner: user,
        name,
        device,
        project,
        projectId,
        pr,
        sites:
          !old.pr &&
          !old.routineId &&
          !old.dataPlan &&
          old.sites.includes(item.name?.split(" · ")[0])
            ? [item.name.split(" · ")[0]]
            : sites,
        title: "补测 · " + short(item.name),
        goal:
          short(item.name) +
          "。预期 " +
          short(item.expected) +
          "。缺少 " +
          short(item.needs) +
          "。补充 " +
          (note || "从当前页面查找可用条件"),
        originalSha: old.report?.changes?.[0]?.sha,
        status: "queued",
      };
      Object.assign(item, {
        childId: id,
        active: true,
        result: "queued",
        note,
      });
      await put("tasks", id, task, undefined, { old, next });
      return task;
    }
    if (b.action === "skipPending") {
      check(note, "请填写跳过原因");
      Object.assign(item, { result: "skipped", note });
    } else {
      check(note && !item.original, "仅对尚未覆盖的场景填写人工核验依据");
      Object.assign(item, {
        result: b.action === "manualPass" ? "passed" : "failed",
        manual: true,
        verifiedAt: Date.now(),
        verifiedBy: name,
        limited: false,
        note,
      });
    }
  }
  const updated = summarize(next);
  await put("tasks", old.id, updated, old, undefined, undefined, {
    role: "user",
    text: clean(
      (item?.manual
        ? item.result === "passed"
          ? "人工通过 · "
          : "人工失败 · "
        : "跳过 · ") +
        (item?.name || "剩余项") +
        " · " +
        note,
    ),
  });
  return present(updated);
}
export const followup_actions = {
  supplement: resolveItem,
  manualPass: resolveItem,
  manualFail: resolveItem,
  skipPending: resolveItem,
  finish: resolveItem,
};
