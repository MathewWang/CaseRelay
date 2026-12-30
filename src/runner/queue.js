export function createQueue({ allRuns, save, execute }) {
  let busy = false;
  async function pump() {
    if (busy) return;
    const r = allRuns()
      .filter((r) => r.status === "queued")
      .sort((a, b) => a.id - b.id)[0];
    if (!r) return;
    busy = true;
    r.status = "running";
    save();
    try {
      await execute(r);
    } finally {
      busy = false;
      void pump();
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
    return () => clearInterval(timer);
  }
  return { tick, start };
}
