import fs from "node:fs";
import { createSlots } from "./runner/slots.js";
import { attachWorker } from "./team-worker.js";
import { openStore } from "./storage/projects.js";
import { sessionStore } from "./storage/session-store.js";
import { presetStore, createPresets } from "./storage/preset-store.js";
import { createSessions } from "./browser/sessions.js";
import { caseReport } from "./domain/cases.js";
import { assert } from "./domain/validation.js";
import { createQueue } from "./runner/queue.js";
import { executeRun } from "./runner/execute.js";
import { createHttp } from "./http.js";
import * as antigravity from "./agents/antigravity.js";
import * as codex from "./agents/codex.js";
import { createPlanner } from "./agents/planner.js";
import { projectRoutes } from "./routes/projects.js";
import { accountRoutes } from "./routes/accounts.js";
import { planningRoutes } from "./routes/planning.js";
import { runRoutes } from "./routes/runs.js";

export function createApp({ port, dir, provider = codex, origin, consent }) {
  const resolve = (kind) =>
    provider === codex && kind === "antigravity" ? antigravity : provider;
  const planner = (kind) => (resolve(kind) === antigravity ? agy : agent);
  const agy = createPlanner(antigravity);
  const agent = createPlanner(provider);
  agent.visual = provider === codex && fs.existsSync(dir + "/visual-enabled");
  const base = "http://127.0.0.1:" + port;
  const { store, allRuns, save, close } = openStore(dir);
  const browsers = new Map();
  const presetStores = new Map();
  function forProject(project) {
    if (!browsers.has(project.id))
      browsers.set(
        project.id,
        createSessions(sessionStore(dir, project.id), project.env),
      );
    return browsers.get(project.id);
  }
  function forPresets(project) {
    if (!presetStores.has(project.id))
      presetStores.set(
        project.id,
        createPresets(presetStore(dir, project.id)),
      );
    return presetStores.get(project.id);
  }
  const view = (p) => ({
    ...p,
    runs: p.runs.map((r) => ({ ...r, cases: caseReport(r) })),
    projects: store.projects.map(({ id, name, runs }) => ({
      id,
      name,
      count: runs.length,
    })),
    sessions: forProject(p).sessionInfo(),
    accounts: forProject(p).list(),
    presets: forPresets(p).list(),
    sessionLocked: forProject(p).locked,
  });

  const slots = createSlots();
  const queue = createQueue({
    slots,
    projectOf: (r) => store.projects.find((p) => p.runs.includes(r)).id,
    allRuns,
    save,
    execute: (r) => {
      const proj = store.projects.find((p) => p.runs.includes(r));
      return executeRun(r, {
        base,
        dir,
        save,
        agent: planner(r.agentKind),
        sessions: forProject(proj),
        presets: forPresets(proj),
      });
    },
  });
  const routes = {
    ...projectRoutes,
    ...accountRoutes,
    ...planningRoutes,
    ...runRoutes,
  };
  async function dispatch(handler, d) {
    const state = store.projects.find(
      (p) => p.id === (d.projectId ?? "default"),
    );
    assert(state, "项目不存在，请刷新页面");
    const sessions = forProject(state);
    const presets = forPresets(state);
    const result = await handler(
      {
        store,
        state,
        sessions,
        presets,
        save,
        view,
        allRuns,
        base,
        dir,
        port,
        agent: planner(state.agent.kind),
        provider: resolve(state.agent.kind),
        resolve,
      },
      d,
    );
    if (result !== undefined) return result;
    save();
    queue.tick();
    return view(state);
  }
  const app = createHttp({
    base,
    dir,
    store,
    routes,
    dispatch,
    origin,
    consent,
  });
  attachWorker(app, {
    resolve,
    slots,
    dir,
    store,
    dispatch,
    routes,
    save,
    forProject,
    forPresets,
    base,
  });
  let stop;
  app.server.once("listening", () => {
    stop = queue.start();
  });
  app.addHook("onClose", async () => {
    stop?.();
    close();
  });
  return app;
}
