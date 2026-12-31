import { collectShots, unlinkShots } from "../routes/runs.js";

// Only new reports explicitly acknowledged by the cloud are eligible.
export function teamCache(
  projects,
  device,
  dir,
  save,
  commit = false,
  now = Date.now(),
) {
  const cutoff = now - 14 * 86400_000;
  const evict = new Set(),
    shots = new Set(),
    protectedShots = new Set();
  const prev = new Map();
  for (const p of projects) {
    prev.set(p, p.runs);
    for (const r of p.runs) {
      const eligible =
        r.teamId &&
        r.syncedDevice === device &&
        r.cloudSyncedAt > 0 &&
        r.cloudSyncedAt < cutoff &&
        r.end &&
        !r.analyzing &&
        ["passed", "partial", "completed", "failed", "blocked"].includes(
          r.status,
        );
      if (eligible) evict.add(r);
      for (const shot of collectShots(r))
        (eligible ? shots : protectedShots).add(shot);
    }
  }
  const unique = [...shots].filter(
    (s) => !protectedShots.has(s) && /^\d+-\d+\.png$/.test(s),
  );
  if (!commit || !evict.size) return { runs: evict.size, shots: unique.length };
  try {
    for (const p of projects) p.runs = p.runs.filter((r) => !evict.has(r));
    save();
  } catch (e) {
    for (const [p, runs] of prev) p.runs = runs;
    throw e;
  }
  return { runs: evict.size, shots: unlinkShots(dir, unique) };
}
