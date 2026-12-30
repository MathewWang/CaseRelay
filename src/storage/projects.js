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
  const ids = db.prepare("SELECT id FROM runs WHERE project=?");
  const projects = db
    .prepare("SELECT id,config FROM projects ORDER BY rowid")
    .all()
    .map(({ id, config }) => ({
      ...JSON.parse(config),
      id,
      runs: records.all(id).map((row) => JSON.parse(row.record)),
    }));
  const store = { projects: projects.length ? projects : legacy(dir) };
  function save() {
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const { id, runs, ...config } of store.projects) {
        upsertProject.run(id, JSON.stringify(config));
        const current = new Set(runs.map((r) => r.id));
        for (const row of ids.all(id))
          if (!current.has(row.id)) remove.run(id, row.id);
        for (const run of runs)
          upsertRun.run(id, run.id, run.status, JSON.stringify(run));
      }
      db.exec("COMMIT");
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
