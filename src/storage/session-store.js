import fs from "node:fs";
import path from "node:path";
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { Entry } from "@napi-rs/keyring";

// Only the CaseRelay key lives in Keychain; authenticated snapshots never enter state.json.
export function sessionStore(dir, id) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw Error("无效项目 ID");
  const folder = path.join(dir, "sessions");
  const file = path.join(folder, id + ".bin");
  // Keep the original identifiers so existing snapshots remain readable.
  const aad = Buffer.from("Relay/project/v1/" + id);
  const key = (create) => {
    const entry = new Entry("Relay.local.sessions", "snapshot-key-v1");
    let secret = entry.getSecret();
    if (!secret && create) {
      secret = randomBytes(32);
      entry.setSecret(secret);
    }
    if (!secret || secret.length !== 32) throw Error("无法使用会话密钥");
    return Buffer.from(secret);
  };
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
