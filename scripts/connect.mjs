import { isConsoleOrigin } from "../src/domain/origin.js";
import fs from "node:fs";
const origin = process.argv[2]?.replace(/\/$/, "");
if (!isConsoleOrigin(origin)) throw Error("需要工作区的 HTTPS 地址");
const dir = process.env.DATA_DIR || ".data";
const res = await fetch(origin + "/config.json", { redirect: "error" });
if (!res.ok) throw Error("无法读取工作区配置");
const { client, region, api } = await res.json();
if (!/^https:\/\/[a-z0-9]+\.execute-api\.[\w-]+\.amazonaws\.com$/.test(api))
  throw Error("无效的服务地址");
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
if (fs.existsSync(dir + "/binding.json"))
  throw Error("请先在执行设备中断开旧绑定");
for (const [file, obj] of [
  ["team", { origin, client, region, api }],
  ["console", { origin }],
]) {
  fs.writeFileSync(dir + "/" + file + ".json", JSON.stringify(obj), {
    mode: 0o600,
  });
}
console.log("工作区已保存，请重启 Runner 并打开 http://127.0.0.1:4317/#device");
