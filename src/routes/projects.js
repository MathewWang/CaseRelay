import { freshProject } from "../storage/projects.js";
import { assert, short } from "../domain/validation.js";
import { config } from "../agents/config.js";
function projectName(store, value, id) {
  const name = String(value || "")
    .trim()
    .normalize("NFC");
  assert(
    name && name.length <= 48 && !/[\x00-\x1f]/.test(name),
    "项目名称需为 1–48 个字符",
  );
  assert(
    !store.projects.some(
      (p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase(),
    ),
    "已有同名项目，请换一个名称",
  );
  return name;
}
function validateUrl(s, port) {
  if (!s) return;
  let u = new URL(s);
  assert(
    ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.port !== String(port),
    "请使用不含账号、参数或片段的 HTTP(S) 站点地址",
  );
}

export function validateSettings(store, state, port, d) {
  const nextName =
    d.setupName === undefined
      ? state.name
      : projectName(store, d.setupName, state.id);
  let env = { web: short(d.web), admin: short(d.admin), repo: short(d.repo) };
  env.repo = env.repo
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/i, "");
  validateUrl(env.web, port);
  validateUrl(env.admin, port);
  assert(
    !env.repo || /^[\w.-]+\/[\w.-]+$/.test(env.repo),
    "仓库格式为 owner/repo",
  );
  return { name: nextName, env };
}
export const projectRoutes = {
  "/projects/create"({ store, save, view }, d) {
    const project = freshProject(
      crypto.randomUUID(),
      projectName(store, d.name),
    );
    store.projects.push(project);
    save();
    return view(project);
  },
  "/projects/rename"({ store, state, save, view }, d) {
    state.name = projectName(store, d.name, state.id);
    save();
    return view(state);
  },
  "/state": ({ view, state }) => view(state),
  "/agent-status": ({ provider }) => provider.connection(),
  "/agent"({ state, save, view }, d) {
    state.agent = config(d);
    save();
    return view(state);
  },
  "/settings"({ store, state, sessions, port }, d) {
    const { name: nextName, env } = validateSettings(store, state, port, d);
    for (const site of ["admin", "web"])
      if (env[site] !== state.env[site]) sessions.clearSessions(site);
    if (env.admin !== state.env.admin || env.repo !== state.env.repo)
      state.routes = {};
    state.name = nextName;
    Object.assign(state.env, env);
  },
};
