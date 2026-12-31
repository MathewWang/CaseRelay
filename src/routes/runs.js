import fs from "node:fs";
import path from "node:path";
import { checkDataPlan } from "../domain/test-data.js";
import { assert, short, selectedEnv, addresses } from "../domain/validation.js";
import { groupCases, setupFor } from "../domain/cases.js";
import { validateRun } from "../domain/script-plan.js";
import { validateBlind } from "../domain/blind.js";

export function collectShots(r, clear = false) {
  const shots = new Set();
  const take = (entry) => {
    if (entry?.shot) {
      shots.add(entry.shot);
      if (clear) delete entry.shot;
    }
  };
  for (const x of r.results || []) take(x);
  for (const g of r.cases || [])
    for (const a of g.attempts || []) {
      for (const x of a.setup || []) take(x);
      for (const x of a.results || []) take(x);
    }
  return [...shots];
}

export function unlinkShots(dir, shots) {
  if (!dir) return 0;
  let removed = 0;
  for (const name of shots) {
    if (!/^[a-zA-Z0-9._-]+\.png$/.test(name)) continue;
    const file = path.join(dir, path.basename(name));
    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        removed++;
      }
    } catch {}
  }
  return removed;
}
export const runRoutes = {
  "/run"({ state, sessions, presets, allRuns, base }, d) {
    let demo = !!d.demo,
      env = {
        ...(d.demo || d.retry ? state.env : selectedEnv(state.env, d.sites)),
      },
      plan = [];
    let retest;
    if (d.blind && !d.retry)
      assert(d.goal && !demo && !d.changes?.length, "盲测需使用固定站点");
    if (d.retry) {
      let old = state.runs.find((x) => x.id === d.retry);
      assert(old);
      if (d.caseStart !== undefined) {
        const group = groupCases(old.plan).find((g) => g.start === d.caseStart);
        assert(group && old.end, "请选择已结束的用例");
        const steps = old.plan.slice(group.start, group.end);
        const setup = setupFor(old, group);
        const sites = new Set([...setup, ...steps].map((c) => c.site));
        assert(
          old.demo || [...sites].every((k) => state.env[k] === old.env[k]),
          "站点配置已更改，请重新生成方案",
        );
        const missing = (old.use || []).filter(
          (k) => sites.has(k) && !sessions.sessionInfo().includes(k),
        );
        if (missing.length) return { loginForRetry: missing[0] };
        retest = { parentId: old.id, caseStart: group.start, setup };
        d = {
          ...old,
          title: "重测 · " + group.name,
          plan: steps,
          pending: [],
          summary: "仅重测选定用例。前置操作会在每次尝试前重建。",
          env: old.demo
            ? old.env
            : {
                ...old.env,
                web: sites.has("web") ? old.env.web : "",
                admin: sites.has("admin") ? old.env.admin : "",
              },
        };
      } else {
        d = old;
        if (old.parentId)
          retest = {
            parentId: old.parentId,
            caseStart: old.caseStart,
            setup: old.setup,
          };
      }

      if (!old.demo && old.goal) {
        assert(
          (old.use || []).every(
            (k) => !d.env[k] || sessions.sessionInfo().includes(k),
          ),
          "登录会话已过期，请在项目设置重新登录",
        );
      }
      demo = old.demo;
      env = d.env;
      plan = d.plan;
    } else if (d.goal) {
      assert(
        JSON.stringify(env) === JSON.stringify(d.env),
        "站点已修改，请重新生成方案",
      );
      assert(
        demo ||
          JSON.stringify(d.versions) === JSON.stringify(sessions.revisions()),
        "登录会话已变更，请重新生成",
      );
      plan = validateRun(
        d.steps,
        [
          ...Object.keys(addresses({ env, demo }, base)),
          ...(!demo ? ["ios", "android"].filter((k) => env[k]) : []),
        ],
        d,
      );
    } else {
      if (demo)
        plan = [
          ["post", "admin", "在运营后台发布活动"],
          ["view", "web", "首页展示已发布的活动"],
          ["hide", "web", "下架后刷新首页，活动消失"],
          ["clean", "admin", "删除测试数据并验证首页"],
        ].map(([kind, site, label]) => ({ kind, site, label }));
      else
        for (let site of ["web", "admin"])
          if (env[site])
            plan.push({ site, label: site + " · 页面正常响应并展示文字" });
      for (let c of (d.checks ?? []).slice(0, 12)) {
        assert(["admin", "web"].includes(c.site) && (demo || env[c.site]));
        if (short(c.text))
          plan.splice(demo ? 2 : plan.length, 0, {
            site: c.site,
            text: short(c.text),
            label: c.site + " · 显示「" + short(c.text) + "」",
          });
      }
    }
    if (d.blind) validateBlind(plan);
    if (!demo && d.goal)
      checkDataPlan([...(retest?.setup || []), ...plan], d.dataPlan);
    assert(plan.length && short(d.title), "请配置站点并填写任务名");
    let now = Date.now();
    while (allRuns().some((r) => r.id === now)) now++;
    state.runs.unshift({
      id: now,
      ...retest,
      ...(retest && d.mobile ? { mobile: d.mobile } : {}),
      blind: d.blind === true,
      ...(d.goal
        ? {
            dataPlan: String(d.dataPlan || "").slice(0, 1000),
            goal: String(d.goal).slice(0, 1500),
            agentName: state.agent.name,
            agentKind: state.agent.kind,
            pending: Array.isArray(d.pending)
              ? d.pending.slice(0, 20).map((c) => ({
                  name: short(c.name),
                  expected: short(c.expected),
                  needs: short(c.needs),
                }))
              : [],
            summary: String(d.summary || "").slice(0, 1500),
            changes: Array.isArray(d.changes)
              ? d.changes.slice(0, 5).map((x) => ({
                  number: Number(x.number),
                  title: short(x.title),
                  sha: short(x.sha),
                  total: Number(x.total),
                  included: Number(x.included),
                  partial: !!x.partial,
                }))
              : [],
            model: state.agent.model,
            ...(d.presetId && presets?.get(d.presetId)
              ? {
                  presetId: d.presetId,
                  presetName: presets.get(d.presetId).name,
                }
              : {}),
            use: demo
              ? []
              : sessions
                  .sessionInfo()
                  .filter(
                    (k) =>
                      env[k] &&
                      k !==
                        (d.presetId ? presets?.get(d.presetId)?.site : null),
                  ),
            accountNames: demo
              ? []
              : sessions
                  .list()
                  .filter(
                    (x) => x.active && env[x.site] && x.status !== "expired",
                  )
                  .map((x) => x.site + " · " + x.name),
            versions: demo ? {} : sessions.revisions(),
          }
        : {}),
      title: short(d.title),
      scope: short(d.scope),
      demo,
      env,
      visible: !!d.visible,
      bug: demo && !!d.bug,
      plan,
      results: [],
      status: "waiting",
    });
  },
  "/cancel"({ state }, d) {
    state.runs = state.runs.filter(
      (r) =>
        r.id !== d.id ||
        r.teamId ||
        !["waiting", "confirmed", "queued"].includes(r.status),
    );
  },
  "/abort"({ state }, d) {
    const r = state.runs.find((x) => x.id === d.id);
    assert(r && !r.teamId, "未找到可中止的本机任务");
    if (["waiting", "confirmed", "queued"].includes(r.status)) {
      state.runs = state.runs.filter((x) => x.id !== d.id);
      return;
    }
    assert(r.status === "running", "仅运行中的任务可以中止");
    r.abortRequested = true;
    if (!r.dataPlan) r._abort?.(); // Keep the browser available for protected cleanup.
  },
  "/delete-run"({ state, dir }, d) {
    const r = state.runs.find((x) => x.id === d.id);
    assert(r && !r.teamId && r.end, "仅可删除已结束的本机任务");
    unlinkShots(dir, collectShots(r));
    state.runs = state.runs.filter((x) => x.id !== d.id);
  },
  "/cleanup"({ state, dir, save, view }, d = {}) {
    const keepRuns = Number(d.keepRuns ?? 30);
    const maxAgeDays = Number(d.maxAgeDays ?? 14);
    assert(
      Number.isInteger(keepRuns) &&
        keepRuns > 0 &&
        keepRuns <= 500 &&
        Number.isInteger(maxAgeDays) &&
        maxAgeDays > 0 &&
        maxAgeDays <= 365,
      "清理范围无效",
    );
    const cutoff = Date.now() - maxAgeDays * 86400000;
    let finishedIndex = 0;
    let removedShots = 0;
    for (const r of state.runs) {
      if (!r.end || r.teamId) continue;
      finishedIndex++;
      if (finishedIndex > keepRuns || r.end < cutoff) {
        removedShots += unlinkShots(dir, collectShots(r, true));
      }
    }
    save();
    return { removedShots, project: view(state) };
  },
  "/approve"({ state }, d) {
    const r = state.runs.find((x) => x.id === d.id);
    assert(r?.status === "waiting" && !r.teamId, "请先核对待确认用例");
    r.approval = "本人确认";
    r.status = "confirmed";
  },
  "/start"({ state }, d) {
    const r = state.runs.find((x) => x.id === d.id);
    assert(
      r?.status === "confirmed" && !r.teamId,
      "请先确认用例，团队任务请在工作区启动",
    );
    r.status = "queued";
  },
};
