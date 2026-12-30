import { isConsoleOrigin } from "./domain/origin.js";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { assert } from "./domain/validation.js";
const secret = () => randomBytes(32).toString("base64url");
export function consoleOrigin(dir) {
  const file = dir + "/console.json";
  if (!fs.existsSync(file)) return "";
  const { origin } = JSON.parse(fs.readFileSync(file));
  assert(isConsoleOrigin(origin), "无效的云端地址");
  return origin;
}
export function attachPairing(app, { base, dir, origin = consoleOrigin(dir) }) {
  const host = new URL(base).host;
  let ticket, session;
  const active = () => !!session && session.expires > Date.now();
  function local(req) {
    assert(req.headers.origin === base, "只能在本机管理配对");
  }
  app.addHook("onRequest", async (req, res) => {
    const from = req.headers.origin;
    assert(req.headers.host === host, "仅允许本机访问");
    if (!from || from === base) {
      if (req.method === "POST")
        assert(
          from === base && req.headers["content-type"] === "application/json",
        );
      return;
    }
    assert(origin && from === origin, "未授权的工作区");
    res.header("Access-Control-Allow-Origin", origin).header("Vary", "Origin");
    if (req.method === "OPTIONS") {
      res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.header("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.header("Access-Control-Allow-Private-Network", "true");
      return res.code(204).send();
    }
    if (req.method === "POST")
      assert(req.headers["content-type"] === "application/json");
    if (
      req.method === "POST" &&
      ["/pair/redeem", "/pair/ready"].includes(req.url)
    )
      return;
    if (!active() || req.headers.authorization !== "Bearer " + session.key)
      return res.code(401).send({ error: "请重新关联本机 Agent" });
    if (
      !["/team/project", "/team/connect", "/team/wake", "/github"].includes(
        req.routeOptions.url,
      )
    )
      return res.code(403).send({ error: "只能从本机访问此操作" });
  });
  app.options("/*", async (req, res) => res.code(204).send());
  app.post("/pair/ready", async () => ({
    ready: !!origin && fs.existsSync(dir + "/team.json"),
  }));
  app.post("/pair/status", async (req) => {
    local(req);
    return { origin, active: active() || fs.existsSync(dir + "/binding.json") };
  });
  app.post("/pair/start", async (req) => {
    local(req);
    assert(origin, "未配置云端地址");
    ticket = { key: secret(), expires: Date.now() + 60000 };
    return { origin, code: ticket.key };
  });
  app.post("/pair/redeem", async (req, res) => {
    if (
      !origin ||
      req.headers.origin !== origin ||
      !ticket ||
      ticket.expires <= Date.now() ||
      ticket.key !== req.body?.code
    )
      return res
        .code(401)
        .send({ error: "关联链接无效或已过期，请从本机重新打开" });
    ticket = null;
    session = { key: secret(), expires: Date.now() + 12 * 3600000 };
    return session;
  });
  app.post("/pair/revoke", async (req) => {
    local(req);
    ticket = session = null;
    return {};
  });
}
