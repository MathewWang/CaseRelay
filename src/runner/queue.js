import { createSlots } from "./slots.js";
export function createQueue({
  allRuns,
  save,
  execute,
  slots = createSlots(),
  projectOf = () => "default",
}) {
  let stopped = false;
  async function run(r, id) {
    try {
      r.status = "running";
      save();
      await execute(r);
    } catch {
      r.status = "blocked";
      r.error = "执行中断";
      r.end = Date.now();
      save();
    } finally {
      slots.release(id);
      pump();
    }
  }
  function pump() {
    if (stopped) return;
    const pending = allRuns()
      .filter((r) => r.status === "queued")
      .sort((a, b) => a.id - b.id);
    for (const r of pending) {
      const id = projectOf(r);
      if (slots.acquire(id)) void run(r, id);
    }
  }
  function tick() {
    for (let r of allRuns())
      if (r.status === "waiting" && Date.now() >= r.deadline) {
        r.approval = "超时无异议";
        r.status = "queued";
        save();
      }
    pump();
  }
  function start() {
    for (let r of allRuns())
      if (r.status === "running") {
        for (const g of r.cases || [])
          if (g.status === "running") {
            g.status = "blocked";
            g.reason = "执行中断";
          }
        r.end = Date.now();
        r.status = "blocked";
        r.error = "服务重启，运行已中断";
      }
    for (const r of allRuns()) r.analyzing = false;
    save();
    const timer = setInterval(tick, 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }
  return { tick, start };
}
