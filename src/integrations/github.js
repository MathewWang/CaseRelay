import { datedPulls } from "./pr-days.js";
import { assert } from "../domain/validation.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
async function github(endpoint) {
  try {
    return JSON.parse(
      (await run("gh", ["api", endpoint], { timeout: 45000, maxBuffer: 16e6 }))
        .stdout,
    );
  } catch {
    throw Error(
      "读取 GitHub 变更失败，请检查仓库权限、版本和 gh 登录状态，或缩小范围后重试。",
    );
  }
}
export async function changes(repo, selection, read = github) {
  if (!selection?.length) return [];
  if (
    !repo ||
    !Array.isArray(selection) ||
    selection.length > 5 ||
    !selection.every((n) => Number.isSafeInteger(n) && n > 0)
  )
    throw Error("请选择 1–5 个 PR");
  const result = [];
  for (const n of new Set(selection)) {
    const endpoint = "repos/" + repo + "/pulls/" + n;
    const meta = await read(endpoint);
    const files = [];
    for (
      let page = 1;
      page <= Math.min(30, Math.ceil(meta.changed_files / 100));
      page++
    ) {
      const batch = await read(endpoint + "/files?per_page=100&page=" + page);
      files.push(...batch);
      if (batch.length < 100) break;
    }
    const check = await read(endpoint);
    if (meta.head.sha !== check.head.sha || meta.base.sha !== check.base.sha)
      throw Error("#" + n + " 在读取期间更新，请重新生成");
    let left = Math.floor(90000 / selection.length);
    const patches = [];
    let partial = files.length !== meta.changed_files;
    for (const f of files) {
      if (
        !f.patch ||
        !left ||
        /(^|\/)(\.env(\.|$)|credentials|secrets?\.)|\.(pem|key|p12)$/i.test(
          f.filename,
        )
      ) {
        partial = true;
        continue;
      }
      const patch = f.patch.slice(0, left);
      if (patch.length !== f.patch.length) partial = true;
      patches.push({ file: f.filename, patch });
      left -= patch.length;
    }
    if (!patches.length)
      throw Error("#" + n + " 没有可用的文本 Diff，未生成测试方案。");
    result.push({
      number: n,
      title: meta.title,
      sha: meta.head.sha,
      total: meta.changed_files,
      included: patches.length,
      partial,
      patches,
    });
  }
  return result;
}
export async function listRefs({ state }, d) {
  let repo = state.env.repo;
  assert(repo, "请先配置仓库");
  if (d.mode === "dated") return datedPulls(repo, d, github);
  let tags = d.mode === "tag";
  if (!tags && d.number) {
    assert(Number.isSafeInteger(d.number) && d.number > 0);
    const pr = await github("repos/" + repo + "/pulls/" + d.number);
    return ["#" + pr.number + " " + pr.title];
  }
  const out = await github(
    "repos/" + repo + (tags ? "/tags" : "/pulls?state=all"),
  );
  return out.map((x) => (tags ? x.name : "#" + x.number + " " + x.title));
}
