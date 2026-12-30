import fs from "node:fs";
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
export function openStore(dir) {
  const file = dir + "/state.json";
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rawState = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file))
    : null;
  if (rawState && !rawState.projects && !fs.existsSync(file + ".pre-projects"))
    fs.copyFileSync(file, file + ".pre-projects");
  const store = rawState?.projects
    ? rawState
    : {
        projects: [
          {
            ...freshProject("default", "默认项目"),
            ...rawState,
          },
        ],
      };
  const allRuns = () => store.projects.flatMap((p) => p.runs);
  const save = () => {
    fs.writeFileSync(file + ".tmp", JSON.stringify(store));
    fs.renameSync(file + ".tmp", file);
  };
  return { store, allRuns, save };
}
