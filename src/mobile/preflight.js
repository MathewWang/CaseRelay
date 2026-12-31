import { randomUUID } from "node:crypto";
import { assert, mobileSites } from "../domain/validation.js";
import { devices, deviceError } from "./devices.js";

// Keep device identifiers on this Runner. Only a random one-use reference
// travels with the cloud job, including when the user chose a simulator.
export function preflights(driver = devices) {
  const tickets = new Map();
  const purge = () => {
    for (const [id, t] of tickets)
      if (t.expires < Date.now()) tickets.delete(id);
  };
  async function check(project, request) {
    purge();
    const { sites, choices = {}, version, source } = request;
    assert(
      Array.isArray(sites) &&
        sites.length > 0 &&
        sites.length <= 2 &&
        sites.every((s) => mobileSites.includes(s)) &&
        source &&
        version,
    );
    const config = {};
    for (const site of sites) {
      const original = project.mobile?.[site];
      if (!original?.id)
        throw deviceError("请先在项目设置中选择 " + site + " 测试设备");
      const all = await driver.discovery(site);
      const alternatives = all.filter((d) => d.kind !== "device");
      let target = original;
      if (choices[site]) {
        const chosen = alternatives.find((d) => d.id === choices[site]);
        assert(chosen, "模拟器不可用，请重新选择");
        target = {
          ...original,
          id: chosen.id,
          name: chosen.name,
          kind: chosen.kind,
        };
      }
      const found = all.find(
        (d) => d.kind === target.kind && d.id === target.id,
      );
      if (!found || (found.kind === "device" && !found.ready))
        return {
          missing: {
            site,
            name: target.name,
            physical: target.kind === "device",
            alternatives,
          },
        };
      config[site] = target;
    }
    await driver.withDevices(config, async () => {});
    const ticket = randomUUID();
    tickets.set(ticket, {
      projectId: project.id,
      source,
      version,
      config,
      expires: Date.now() + 30 * 60 * 1000,
    });
    return { ticket };
  }
  function consume(task, sites) {
    purge();
    const t = tickets.get(task.mobileTicket);
    if (
      !t ||
      t.projectId !== task.projectId ||
      t.source !== task.planRef ||
      t.version !== task.suiteVersion ||
      sites.length !== Object.keys(t.config).length ||
      !sites.every((k) => t.config[k])
    )
      throw deviceError("设备检查已失效，请重新开始测试");
    tickets.delete(task.mobileTicket);
    return t.config;
  }
  return { check, consume };
}
