import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { defaults } from "../agents/config.js";

export function freshProject(id, name) {
  return {
    id,
    name,
    env: { web: "", admin: "", repo: "" },
    agent: { ...defaults },
    runs: [],
  };
}
function legacy(dir) {
  const file = dir + "/state.json";
  if (!fs.existsSync(file)) return [freshProject("default", "默认项目")];
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (data.projects) return data.projects;
  if (!fs.existsSync(file + ".pre-projects"))
    fs.copyFileSync(file, file + ".pre-projects");
  return [{ ...freshProject("default", "默认项目"), ...data }];
}

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dir + "/caserelay.sqlite");
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, config TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS runs(project TEXT REFERENCES projects(id),id INTEGER,status TEXT NOT NULL,record TEXT NOT NULL,PRIMARY KEY(project,id));
 CREATE INDEX IF NOT EXISTS run_status ON runs(project,status,id DESC);`);
  const upsertProject = db.prepare(
    "INSERT INTO projects VALUES(?,?) ON CONFLICT(id) DO UPDATE SET config=excluded.config WHERE config<>excluded.config",
  );
  const upsertRun = db.prepare(
    "INSERT INTO runs VALUES(?,?,?,?) ON CONFLICT(project,id) DO UPDATE SET status=excluded.status, record=excluded.record WHERE record<>excluded.record",
  );
  const remove = db.prepare("DELETE FROM runs WHERE project=? AND id=?");
  const records = db.prepare(
    "SELECT record FROM runs WHERE project=? ORDER BY id DESC",
  );
  const synced = new WeakSet();
  const savedProjects = new Map();
  const savedRuns = new Map();
  const projects = db
    .prepare("SELECT id,config FROM projects ORDER BY rowid")
    .all()
    .map(({ id, config }) => {
      savedProjects.set(id, config);
      const runMap = new Map();
      const runs = records.all(id).map((row) => {
        const parsed = JSON.parse(row.record);
        if (parsed.teamId && parsed.cloudSyncedAt) synced.add(parsed);
        runMap.set(parsed.id, row.record);
        return parsed;
      });
      savedRuns.set(id, runMap);
      return { ...JSON.parse(config), id, runs };
    });
  const store = { projects: projects.length ? projects : legacy(dir) };
  function save() {
    const projectWrites = [];
    const runDeletes = [];
    const runWrites = [];
    for (const { id, runs, ...config } of store.projects) {
      const cfg = JSON.stringify(config);
      if (savedProjects.get(id) !== cfg) projectWrites.push([id, cfg]);
      const prevRuns = savedRuns.get(id) || new Map();
      const current = new Set(runs.map((r) => r.id));
      for (const prevId of prevRuns.keys())
        if (!current.has(prevId)) runDeletes.push([id, prevId]);
      for (const run of runs) {
        if (synced.has(run) && prevRuns.has(run.id)) continue;
        const rec = JSON.stringify(run);
        if (prevRuns.get(run.id) !== rec)
          runWrites.push([id, run.id, run.status, rec, run]);
      }
    }
    if (!projectWrites.length && !runDeletes.length && !runWrites.length)
      return;
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const [id, cfg] of projectWrites) upsertProject.run(id, cfg);
      for (const [id, runId] of runDeletes) remove.run(id, runId);
      for (const [id, runId, status, rec] of runWrites)
        upsertRun.run(id, runId, status, rec);
      db.exec("COMMIT");
      for (const [id, cfg] of projectWrites) savedProjects.set(id, cfg);
      for (const [id, runId] of runDeletes) savedRuns.get(id)?.delete(runId);
      for (const [id, runId, , rec, run] of runWrites) {
        if (run.teamId && run.cloudSyncedAt) synced.add(run);
        if (!savedRuns.has(id)) savedRuns.set(id, new Map());
        savedRuns.get(id).set(runId, rec);
      }
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return {
    store,
    allRuns: () => store.projects.flatMap((p) => p.runs),
    save,
    close: () => db.close(),
  };
}
