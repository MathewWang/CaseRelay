import { ref } from "vue";
export const cloud = location.hostname !== "127.0.0.1";
export const runner = cloud ? "http://127.0.0.1:4317" : "";
export const connectionError = ref("");
const storageKey = "caserelay-session";
export async function request(path: string, body?: object) {
  const token = cloud ? sessionStorage.getItem(storageKey) : null;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (body) headers["Content-Type"] = "application/json";
  let result;
  try {
    result = await fetch(runner + path, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      referrerPolicy: "no-referrer",
      credentials: "omit",
    });
  } catch {
    if (cloud)
      connectionError.value =
        "无法连接本机 Runner。请确认它正在运行，并允许浏览器访问本地网络。";
    throw Error(connectionError.value || "本机服务不可用");
  }
  if (result.status === 401 && cloud) {
    sessionStorage.removeItem(storageKey);
    connectionError.value = "请在执行设备中重新连接本机 Agent。";
  }
  return result;
}
export async function redeem(code: string) {
  const res = await request("/pair/redeem", { code });
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  sessionStorage.setItem(storageKey, data.key);
  connectionError.value = "";
}
export async function connect() {
  if (!cloud) return true;
  const code = new URLSearchParams(location.hash.slice(1)).get("pair");
  if (code) {
    history.replaceState(null, "", location.pathname + location.search);
    await redeem(code);
  }
  return !!sessionStorage.getItem(storageKey);
}
