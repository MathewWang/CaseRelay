import { randomBytes } from "node:crypto";
import { check, hash } from "./rules.mjs";
import { reportFor } from "./case-report.mjs";

const week = 7 * 86400;
const headers = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer",
};
export function createShares(store, now = () => Math.floor(Date.now() / 1000)) {
  async function manage(user, _, b) {
    check(
      typeof b.id === "string" &&
        b.id.length <= 100 &&
        typeof b.ref === "string" &&
        /^[cp]\d{1,4}$/.test(b.ref),
    );
    const task = await store.task(b.id);
    check(task && task.id === b.id, "任务不存在");
    const owner = task.owner === user;
    const id = hash(JSON.stringify([task.owner, b.id, b.ref]));
    const existing = owner ? await store.find(id) : undefined;
    const active = existing?.expiresAt > now() ? existing : undefined;
    if (b.action !== "caseBrief") {
      check(owner, "仅任务发起人能管理外部链接");
      check(
        (active?.token || "") === (b.previous || ""),
        "链接已变化，请重新预览",
      );
      if (b.action === "revokeCaseLink") {
        if (active) await store.remove(id, existing);
        return {};
      }
    }
    const report = await reportFor(task, b.ref, store.task);
    const version = hash(report.text);
    let link = active;
    if (b.action === "createCaseLink") {
      check(version === b.version, "结果已更新，请重新预览");
      link = {
        token: id + "." + randomBytes(32).toString("base64url"),
        expiresAt: now() + week,
        text: report.text,
      };
      await store.save(id, link, existing);
    }
    return { ...report, version, link };
  }
  async function read(token) {
    const missing = {
      statusCode: 404,
      headers,
      body: "分享链接无效、已过期或已撤销。",
    };
    if (typeof token !== "string" || !/^([a-f0-9]{64})\.[\w-]{43}$/.test(token))
      return missing;
    const link = await store.find(token.split(".")[0]);
    if (!link || link.token !== token || !(link.expiresAt > now()))
      return missing;
    return { statusCode: 200, headers, body: link.text };
  }
  return {
    actions: {
      caseBrief: manage,
      createCaseLink: manage,
      revokeCaseLink: manage,
    },
    read,
  };
}
