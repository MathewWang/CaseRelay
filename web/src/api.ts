import type { Project, Proposal, Site } from "./types";
type Responses = {
  state: Project;
  "projects/create": Project;
  "projects/rename": Project;
  settings: Project;
  agent: Project;
  "agent-status": { ok: boolean; version: string };
  accounts: Project;
  presets: Project;
  login: unknown;
  capture: Site[];
  logout: Site[];
  github: string[];
  generate: Proposal;
  run: Project | { loginForRetry: Site };
  approve: Project;
  start: Project;
  cancel: Project;
  abort: Project;
  "delete-run": Project;
  cleanup: { removedShots: number; project: Project };
};
const projectId =
  new URLSearchParams(location.search).get("project") ||
  localStorage.getItem("relayProject") ||
  "default";
export async function api<K extends keyof Responses>(
  route: K,
  data: object = {},
): Promise<Responses[K]> {
  const res = await fetch("/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ projectId, ...data }),
  });
  const out = await res.json();
  if (!res.ok && route === "state" && out.error === "项目不存在，请刷新页面") {
    localStorage.removeItem("relayProject");
    location.replace("/");
  }
  if (!res.ok) throw Error(out.error);
  return out;
}
