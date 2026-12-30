import { assert as ensure } from "../domain/validation.js";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
export const defaults = {
  name: "CaseRelay Codex",
  model: "",
  root: process.cwd(),
  files: "",
};
export function selectAgent(current, kind) {
  if (kind === undefined || kind === (current.kind || "codex")) return current;
  ensure(["codex", "antigravity"].includes(kind), "不支持的 Agent");
  return {
    ...defaults,
    kind,
    model: "",
    name: kind === "codex" ? defaults.name : "Antigravity",
  };
}
export function config(d) {
  const name = String(d.name || "")
    .trim()
    .slice(0, 64);
  const model = String(d.model || "").trim();
  ensure(name && /^[a-zA-Z0-9_.-]{0,64}$/.test(model), "请检查名称和模型名");
  const root = path.resolve(
    String(d.root || defaults.root).replace(/^~\//, os.homedir() + "/"),
  );
  ensure(
    fs.existsSync(root) && fs.statSync(root).isDirectory(),
    "工作目录不存在",
  );
  const a = {
    kind: selectAgent(defaults, d.kind).kind || "codex",
    name,
    model,
    root: fs.realpathSync(root),
    files: String(d.files || "").trim(),
  };
  sources(a);
  return a;
}
export function sources(a) {
  const out = {};
  const files = a.files
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  ensure(files.length <= 4, "最多选择 4 个文件");
  for (const f of files) {
    const full = path.resolve(a.root, f);
    ensure(
      !path.isAbsolute(f) &&
        fs.existsSync(full) &&
        fs.realpathSync(full).startsWith(a.root + path.sep) &&
        /\.(jsx?|tsx?|html|md|vue|svelte|py|go|java|swift|kt|rb)$/i.test(f) &&
        !/(^|\/)\.|secrets?|credentials?|tokens?|passwords?/i.test(f),
      "请填写目录内的普通源码或文档相对路径",
    );
    const stat = fs.statSync(full);
    ensure(stat.isFile() && stat.size < 1000000, "文件需小于 1 MB");
    out[f] = fs.readFileSync(full, "utf8").slice(0, 5000);
  }
  return out;
}
