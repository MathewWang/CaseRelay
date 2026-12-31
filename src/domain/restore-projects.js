import { validateSettings } from "../routes/projects.js";
import { appId } from "../mobile/devices.js";
import { freshProject } from "../storage/projects.js";
import { assert } from "./validation.js";

export function prepareProjects(store, items, port) {
  const old = store.projects[0];
  assert(
    store.projects.length === 1 &&
      old.id === "default" &&
      !old.runs.length &&
      !old.env.admin &&
      !old.env.web &&
      !old.env.ios &&
      !old.env.android &&
      !old.env.repo &&
      !old.agentProfiles &&
      old.name === "默认项目" &&
      JSON.stringify(old.agent) ===
        JSON.stringify(freshProject("default", "").agent),
    "为避免覆盖，请使用全新、未配置的 Runner",
  );
  assert(
    Array.isArray(items) &&
      items.length &&
      new Set(items.map((i) => i.id)).size === items.length,
  );
  const projects = [];
  for (const item of items) {
    assert(
      /^(default|[a-f0-9-]{36})$/.test(item.id) &&
        (item.admin || item.web || item.ios || item.android),
    );
    const p = freshProject(item.id, item.name);
    const settings = validateSettings({ projects }, p, port, {
      setupName: item.name,
      web: item.web,
      admin: item.admin,
      repo: item.repo,
      kind: item.kind,
    });
    for (const site of ["ios", "android"])
      if (item[site]) {
        assert(
          typeof item[site] === "string" &&
            item[site].length <= 180 &&
            appId.test(item[site]),
        );
        settings.env[site] = item[site];
        settings.mobile ??= {};
        settings.mobile[site] = {
          app: item[site],
          id: "",
          name: "请重新选择本机设备",
          kind: "device",
        };
      }
    projects.push({ ...p, ...settings });
  }
  return projects;
}
