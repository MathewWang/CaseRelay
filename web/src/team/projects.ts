import type { Board } from "./client";

export type ProjectOption = {
  key: string;
  name: string;
  owner?: string;
  archived?: boolean;
};
export const projectKey = (device: string, id?: string) =>
  device + "/" + (id || "default");
export function catalog(board: Board) {
  const items = new Map<string, ProjectOption>();
  for (const d of board.devices) {
    for (const p of d.projects || [d]) {
      const key = projectKey(d.id, p.projectId);
      items.set(key, { key, name: p.project, owner: d.name });
    }
  }
  for (const t of [
    ...(board.archived || []),
    ...(board.routines || []),
    ...board.tasks,
  ]) {
    if (!t.device || !t.project) continue;
    const key = projectKey(t.device, t.projectId);
    if (!items.has(key))
      items.set(key, { key, name: t.project, archived: true });
  }
  return Array.from(items.values());
}
