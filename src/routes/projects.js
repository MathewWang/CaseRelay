import { mobileConfig } from "../mobile/devices.js";
import { freshProject } from "../storage/projects.js";
import { assert, short } from "../domain/validation.js";
import { config, selectAgent } from "../agents/config.js";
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
  const selected = selectAgent(state.agent, d.kind);
  const agent =
    selected === state.agent
      ? selected
      : state.agentProfiles?.[d.kind] || selected;
  if (d.agentOnly) return { name: state.name, env: state.env, agent };
  const nextName =
    d.setupName === undefined
      ? state.name
      : projectName(store, d.setupName, state.id);
  let env = { web: short(d.web), admin: short(d.admin), repo: short(d.repo) };
  const mobile = mobileConfig(d.mobile ?? state.mobile);
  for (const site of ["ios", "android"])
    if (mobile[site]) env[site] = mobile[site].app;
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
  return {
    name: nextName,
    env,
    agent,
    ...(Object.keys(mobile).length || state.mobile ? { mobile } : {}),
  };
}
function changeAgent(state, next) {
  const previous = state.agent.kind || "codex";
  if (previous !== (next.kind || "codex")) {
    state.agentProfiles = { ...state.agentProfiles, [previous]: state.agent };
  }
  state.agent = next;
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
  "/agent-status": ({ resolve, state }, d) =>
    resolve(selectAgent(state.agent, d.kind).kind).connection(),
  "/agent"({ state, save, view }, d) {
    changeAgent(state, config(d));
    save();
    return view(state);
  },
  "/settings"({ store, state, sessions, port }, d) {
    const {
      name: nextName,
      mobile,
      env,
      agent,
    } = validateSettings(store, state, port, d);
    for (const site of ["admin", "web"])
      if (env[site] !== state.env[site]) sessions.clearSessions(site);
    if (env.admin !== state.env.admin || env.repo !== state.env.repo)
      state.routes = {};
    state.name = nextName;
    changeAgent(state, agent);
    if (mobile) {
      state.mobile = mobile;
      // Preserve the canonical platform order used by the Runner binding.
      delete state.env.ios;
      delete state.env.android;
    }
    Object.assign(state.env, env);
  },
};
