import { check } from "./rules.mjs";

// Allowlist settings only. Never back up agent paths, files, secrets or browser state.
export function projectBackup(device, items) {
  const current = device.projects || [device];
  check(
    Array.isArray(items) && items.length === current.length && items.length > 0,
    "请重新备份全部项目",
  );
  return current.map((p) => {
    const entry = items.find((i) => i.id === p.projectId);
    check(
      entry &&
        ["codex", "antigravity"].includes(entry.kind) &&
        p.project === entry.name &&
        p.repo === entry.repo,
      "项目已变化，请重新备份",
    );
    const copy = {
      id: p.projectId,
      name: p.project,
      repo: p.repo,
      kind: entry.kind,
    };
    for (const site of ["web", "admin"]) {
      const address = entry[site] || "";
      check(p.sites.includes(site) === !!address, "站点配置已变更");
      if (address) {
        const u = new URL(address);
        check(
          typeof address === "string" &&
            address.length <= 160 &&
            /^https?:$/.test(u.protocol) &&
            !u.username &&
            !u.password &&
            !u.hash &&
            !u.search &&
            !/[?#]/.test(address),
          "备份地址不能包含凭据、查询参数或片段",
        );
      }
      copy[site] = address;
    }
    for (const site of ["ios", "android"]) {
      check(p.sites.includes(site) === !!entry[site], "App 配置已变更");
      if (entry[site]) {
        check(
          typeof entry[site] === "string" &&
            entry[site].length <= 180 &&
            /^[A-Za-z][\w-]*(?:\.[\w-]+)+$/.test(entry[site]),
          "App 标识无效",
        );
        copy[site] = entry[site];
      }
    }
    return copy;
  });
}
export function canRestore(d, user, version, queue, now = Date.now()) {
  check(
    d?.owner === user && d.backup && d.backupAt === version,
    "备份已变化，请重新查看",
  );
  check(
    now - d.seen > 120000 && !d.used && !queue.length,
    "请先结束所有排队和执行中的任务，并关闭原 Runner 至少两分钟",
  );
  return projectBackup(d, d.backup);
}
