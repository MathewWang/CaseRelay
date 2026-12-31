import test from "node:test";
import assert from "node:assert/strict";
import { reportFor } from "../../cloud/case-report.mjs";
import { createShares } from "../../cloud/shares.mjs";

function sample() {
  return {
    id: "run",
    owner: "member",
    project: "测试",
    sites: ["web"],
    created: 1700000000000,
    pr: 42,
    status: "failed",
    goal: "页面加载 token=hidden-secret",
    planInputs: [
      { caseName: "其他用例", site: "web", action: "see", target: "私有信息" },
      { caseName: "首页", site: "web", action: "open" },
      { caseName: "首页", site: "web", action: "see", target: "发现" },
    ],
    report: {
      cases: [
        { name: "其他用例", status: "passed" },
        { name: "首页", attempts: 3, status: "failed" },
      ],
      steps: [
        "通过 · 私有信息",
        "通过 · 打开站点",
        "失败 · 验证可见 · 未找到发现",
      ],
      analysis: "私有分析",
      images: [0],
      pending: [{ name: "别的补测", note: "内部记录" }],
    },
  };
}
test("case snapshot scopes old evidence and keeps the failure and assertion separate", async () => {
  const t = sample();
  const brief = await reportFor(t, "c1");
  assert.match(brief.text, /第 2 步/);
  assert.match(brief.text, /应显示 发现/);
  assert.match(brief.text, /3 次尝试/);
  assert.match(brief.text, /未找到发现/);
  assert.doesNotMatch(brief.text, /私有|hidden-secret|内部记录|member/);
  t.report.cases[1].name = "不匹配";
  assert.doesNotMatch((await reportFor(t, "c1")).text, /未找到发现/);
});
test("input values, URLs and errors echoing a form are not shared", async () => {
  const t = sample();
  Object.assign(t.planInputs[2], {
    action: "fill",
    value: "secret-value",
    target: "name https://secret.example",
  });
  t.report.steps[2] = "失败 · 填写 · secret-value";
  t.planInputs[1].target = "secret-value";
  const data = await reportFor(t, "c1");
  assert.doesNotMatch(data.text, /secret/);
  assert.match(data.text, /输入值/);
});
test("only the bound child contributes follow-up evidence", async () => {
  const t = sample(),
    child = {
      ...sample(),
      id: "child",
      itemIndex: 0,
      parentId: t.id,
      report: {
        cases: [{ status: "failed", name: "检查", reason: "Conflict" }],
      },
    };
  Object.assign(t.report.pending[0], { result: "failed", childId: "child" });
  assert.match((await reportFor(t, "p0", async () => child)).text, /Conflict/);
  child.itemIndex = 1;
  assert.doesNotMatch(
    (await reportFor(t, "p0", async () => child)).text,
    /Conflict/,
  );
});
test("preview is private, version-bound, immutable, revocable and expires without waiting for TTL", async () => {
  let now = 10;
  const t = sample(),
    data = new Map();
  const { actions, read } = createShares(
    {
      task: async () => t,
      find: (id) => data.get(id),
      save: (id, value) => data.set(id, value),
      remove: (id) => data.delete(id),
    },
    () => now,
  );
  const request = (action, user = "member", fields = {}) =>
    actions[action](user, "", { action, id: t.id, ref: "c1", ...fields });
  const preview = await request("caseBrief");
  assert.equal(data.size, 0);
  await assert.rejects(request("createCaseLink", "other", preview));
  await assert.rejects(
    request("createCaseLink", "member", { version: "wrong" }),
  );
  await assert.rejects(request("caseBrief", "member", { ref: "c99" }));
  const { link } = await request("createCaseLink", "member", preview);
  assert.equal((await request("caseBrief", "other")).link, undefined);
  assert.equal((await read(link.token)).body, preview.text);
  assert.equal((await read("invalid")).statusCode, 404);
  assert.equal(
    (await read(link.token.slice(0, 65) + "x".repeat(43))).statusCode,
    404,
  );
  t.report.steps[2] = "失败 · 验证可见 · 更新后的报错";
  assert.equal((await read(link.token)).body, preview.text);
  const latest = await request("caseBrief");
  assert.notEqual(latest.version, preview.version);
  const next = (
    await request("createCaseLink", "member", {
      version: latest.version,
      previous: link.token,
    })
  ).link;
  assert.equal((await read(link.token)).statusCode, 404);
  await assert.rejects(
    request("revokeCaseLink", "other", { previous: next.token }),
  );
  await request("revokeCaseLink", "member", { previous: next.token });
  assert.equal((await read(next.token)).statusCode, 404);
  const final = (
    await request("createCaseLink", "member", { version: latest.version })
  ).link;
  now = final.expiresAt;
  assert.equal((await read(final.token)).statusCode, 404);
});
