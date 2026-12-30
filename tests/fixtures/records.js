import { DatabaseSync } from "node:sqlite";
export function records(dir) {
  const db = new DatabaseSync(dir + "/caserelay.sqlite", { readOnly: true });
  try {
    return {
      projects: db.prepare("SELECT config FROM projects").all(),
      runs: db
        .prepare("SELECT record FROM runs ORDER BY id DESC")
        .all()
        .map((r) => JSON.parse(r.record)),
    };
  } finally {
    db.close();
  }
}
