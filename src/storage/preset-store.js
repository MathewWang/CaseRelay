import fs from "node:fs";
import path from "node:path";
import crypto, {
  randomBytes,
  createCipheriv,
  createDecipheriv,
} from "node:crypto";
import { Entry } from "@napi-rs/keyring";
import { assert as ensure } from "../domain/validation.js";

export function maskAccount(value) {
  const s = String(value || "").trim();
  if (!s) return "";
  const at = s.indexOf("@");
  if (at > 0) {
    const head = s.slice(0, at);
    const domain = s.slice(at);
    return (
      (head.length <= 2 ? head[0] + "*" : head.slice(0, 2) + "***") + domain
    );
  }
  if (s.length <= 4) return s[0] + "***";
  return s.slice(0, 2) + "***" + s.slice(-2);
}

export function publicPreset(p) {
  return {
    id: p.id,
    site: p.site,
    name: p.name,
    accountHint: maskAccount(p.username),
    hasPassword: !!p.password,
    note: p.note || "",
    savedAt: p.savedAt,
  };
}

export function presetStore(dir, id, keyProvider) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw Error("无效项目 ID");
  const folder = path.join(dir, "presets");
  const file = path.join(folder, id + ".bin");
  const aad = Buffer.from("Relay/presets/v1/" + id);
  const key =
    keyProvider ||
    ((create) => {
      const entry = new Entry("Relay.local.sessions", "snapshot-key-v1");
      let secret = entry.getSecret();
      if (!secret && create) {
        secret = randomBytes(32);
        entry.setSecret(secret);
      }
      if (!secret || secret.length !== 32) throw Error("无法使用加密密钥");
      return Buffer.from(secret);
    });
  return {
    load() {
      if (!fs.existsSync(file)) return [];
      const bytes = fs.readFileSync(file);
      const dec = createDecipheriv(
        "aes-256-gcm",
        key(false),
        bytes.subarray(0, 12),
      );
      dec.setAAD(aad);
      dec.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([dec.update(bytes.subarray(28)), dec.final()]).toString(),
      );
    },
    save(records) {
      if (!records.length) {
        fs.rmSync(file, { force: true });
        return;
      }
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      const iv = randomBytes(12);
      const enc = createCipheriv("aes-256-gcm", key(!fs.existsSync(file)), iv);
      enc.setAAD(aad);
      const data = Buffer.concat([
        enc.update(JSON.stringify(records), "utf8"),
        enc.final(),
      ]);
      const tmp = file + "." + randomBytes(8).toString("hex");
      try {
        fs.writeFileSync(tmp, Buffer.concat([iv, enc.getAuthTag(), data]), {
          mode: 0o600,
          flag: "wx",
        });
        fs.renameSync(tmp, file);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    },
  };
}

export function createPresets(vault) {
  let items = [];
  let locked = false;
  function restore() {
    try {
      items = vault?.load() || [];
      locked = false;
    } catch {
      locked = true;
      items = [];
    }
  }
  restore();
  function commit(next) {
    ensure(!locked, "账号预设文件无法解密，请解锁钥匙串后重新加载");
    try {
      vault?.save(next);
    } catch {
      throw Error("无法保存加密账号预设，请检查钥匙串和本地目录权限");
    }
    items = next;
  }
  function list() {
    return items.map(publicPreset);
  }
  function get(id) {
    return items.find((p) => p.id === id) || null;
  }
  function add(d) {
    const site = d?.site;
    ensure(["web", "admin"].includes(site), "请选择预设所属站点");
    const name = String(d?.name || "").trim();
    const username = String(d?.username || "").trim();
    const password = String(d?.password || "");
    const note = String(d?.note || "").trim();
    ensure(name && name.length <= 40, "请填写预设名称（最多 40 字）");
    ensure(
      username && username.length <= 120,
      "请填写测试账号/邮箱/手机号（最多 120 字）",
    );
    ensure(password.length <= 120, "密码最多 120 字");
    ensure(note.length <= 160, "备注最多 160 字");
    ensure(
      !items.some((p) => p.site === site && p.name === name),
      "该站点已存在同名预设",
    );
    ensure(items.length < 12, "单个项目最多保存 12 个测试账号预设");
    const record = {
      id: crypto.randomUUID(),
      origin: d.origin,
      site,
      name,
      username,
      password,
      note,
      savedAt: Date.now(),
    };
    commit([...items, record]);
    return publicPreset(record);
  }
  function upsert(d) {
    const site = d?.site;
    ensure(["web", "admin"].includes(site), "请选择预设所属站点");
    const username = String(d?.username || "").trim();
    const password = String(d?.password || "");
    const note = String(d?.note || "").trim();
    if (!username) {
      commit(items.filter((p) => p.site !== site));
      return null;
    }
    const existing = items.find((p) => p.site === site);
    ensure(
      !d.keepPassword ||
        password ||
        !existing?.password ||
        existing.origin === d.origin,
      "站点地址已变更，请重新填写测试账号密码",
    );
    const name =
      String(d?.name || "").trim() ||
      existing?.name ||
      (site === "admin" ? "运营后台测试账号" : "Web 测试账号");
    ensure(name.length <= 40, "预设名称最多 40 字");
    ensure(username.length <= 120, "账号最多 120 字");
    ensure(password.length <= 120, "密码最多 120 字");
    ensure(note.length <= 160, "说明最多 160 字");
    const record = {
      id: existing?.id || crypto.randomUUID(),
      origin: d.origin,
      site,
      name,
      username,
      password: password || (d?.keepPassword ? existing?.password || "" : ""),
      note,
      savedAt: Date.now(),
    };
    commit([...items.filter((p) => p.site !== site), record]);
    return publicPreset(record);
  }
  function remove(id) {
    ensure(
      items.some((p) => p.id === id),
      "未找到测试账号预设",
    );
    commit(items.filter((p) => p.id !== id));
  }
  return {
    list,
    get,
    add,
    upsert,
    remove,
    restore,
    get locked() {
      return locked;
    },
  };
}
