import { DeleteItemCommand } from "@aws-sdk/client-dynamodb";
import { randomBytes, randomUUID } from "node:crypto";
import { check, hash, short } from "./rules.mjs";
import { db, TableName, key, get, list, projectKey } from "./store.mjs";
import { put } from "./task-write.mjs";
export const publicDevice = ({ digest, ...d }) => d;
async function register(user, name, b) {
  const token = randomBytes(32).toString("hex");
  const d = {
    id: randomUUID(),
    owner: user,
    name,
    project: short(b.project),
    repo: short(b.repo),
    sites: b.sites.filter((s) => ["admin", "web"].includes(s)),
    ...(b.projectId ? { projectId: short(b.projectId) } : {}),
    digest: hash(token),
    seen: 0,
  };
  check(d.project && d.sites.length, "请先配置测试站点");
  await put("devices", d.id, d);
  return { device: publicDevice(d), token };
}
async function revoke(user, name, b) {
  const d = await get("devices", b.device);
  check(d && d.owner === user);
  // Keep project history discoverable after the execution device is removed.
  for (const p of d.projects || [d]) {
    const ref = {
      device: d.id,
      projectId: p.projectId,
      project: p.project,
    };
    await put("archivedProjects", projectKey(ref), ref);
  }
  await db.send(
    new DeleteItemCommand({ TableName, Key: key("devices", d.id) }),
  );
  return {};
}
async function loadRoutines(user, name, b) {
  const routines = "routines/" + user;
  return { routines: await list(routines, 10000) };
}
async function deleteRoutine(user, name, b) {
  const routines = "routines/" + user;

  check(typeof b.id === "string" && b.id);
  await db.send(new DeleteItemCommand({ TableName, Key: key(routines, b.id) }));
  return {};
}
export const devices = {
  register: register,
  revoke: revoke,
  routines: loadRoutines,
  deleteRoutine: deleteRoutine,
};
