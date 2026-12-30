import fs from "node:fs";
import { assert } from "./domain/validation.js";
import { caseReport } from "./domain/cases.js";

// A runner pulls only its own work. Never send cookies, model credentials, source files or the PR patch.
export function attachWorker(
  app,
  { dir, store, dispatch, routes, save, forProject, base },
) {
  const configFile = dir + "/team.json",
    bindingFile = dir + "/binding.json";
  if (!fs.existsSync(configFile)) return;
  const { api, origin } = JSON.parse(fs.readFileSync(configFile));
  assert(
    /^https:\/\/[a-z0-9]+\.execute-api\.[\w-]+\.amazonaws\.com$/.test(api),
  );
  let binding = fs.existsSync(bindingFile)
    ? JSON.parse(fs.readFileSync(bindingFile))
    : null;
  let timer,
    busy = false,
    stopped = false;
  const config = (p) => JSON.stringify([p.id, p.env, p.agent]);
  function wake(ms = 0) {
    clearTimeout(timer);
    if (binding && !stopped) {
      timer = setTimeout(tick, ms);
      timer.unref();
    }
  }
  function disconnect() {
    binding = null;
    clearTimeout(timer);
    fs.rmSync(bindingFile, { force: true });
  }
  function metadata(project) {
    const { id, name, env } = project;
    return {
      id,
      name,
      env: { web: env.web, admin: env.admin, repo: env.repo },
      sessions: forProject(project).sessionInfo(),
      projects: store.projects.map(({ id, name }) => ({ id, name })),
    };
  }
  function selected(req) {
    assert(req.headers.origin === origin);
    return store.projects.find((p) => p.id === req.body.projectId);
  }
  app.post("/team/project", async (req) =>
    metadata(selected(req) || store.projects[0]),
  );
  app.post("/team/setup", async (req) => {
    const project = selected(req);
    assert(project, "项目不存在");
    const { name, web, admin, repo } = req.body;
    assert(
      typeof web === "string" &&
        typeof admin === "string" &&
        (web.trim() || admin.trim()),
      "请填写至少一个测试地址",
    );
    assert(
      !project.runs.some((r) => !r.end || r.analyzing),
      "项目有未完成任务，请稍后修改",
    );
    assert(binding?.projectId !== project.id, "请先解除设备绑定，再修改项目");
    await dispatch(routes["/settings"], {
      projectId: project.id,
      setupName: name,
      web,
      admin,
      repo,
    });
    return metadata(project);
  });
  app.post("/team/site", async (req) => {
    const project = selected(req);
    const { site, action } = req.body;
    assert(project && ["admin", "web"].includes(site) && project.env[site]);
    assert(["login", "capture"].includes(action));
    await dispatch(routes["/" + action], {
      projectId: project.id,
      site,
      current: true,
    });
    return metadata(project);
  });
  app.post("/team/connect", async (req) => {
    assert(req.headers.origin === origin);
    const { projectId, device, token, images } = req.body;
    const p = store.projects.find((x) => x.id === projectId);
    assert(p && /^[a-f0-9-]{36}$/.test(device) && /^[a-f0-9]{64}$/.test(token));
    const next = {
      projectId,
      device,
      token,
      images: images === true,
      config: config(p),
      api,
    };
    await send(next, { action: "poll" });
    fs.writeFileSync(bindingFile, JSON.stringify(next), { mode: 0o600 });
    binding = next;
    wake();
    return { device };
  });
  app.post("/team/wake", async (req) => {
    assert(req.headers.origin === origin);
    wake();
    return { device: binding?.device };
  });
  app.addHook("onClose", async () => {
    stopped = true;
    clearTimeout(timer);
  });
  app.addHook("onResponse", async (req, reply) => {
    if (
      reply.statusCode === 200 &&
      req.url === "/pair/revoke" &&
      req.headers.origin !== origin &&
      req.method === "POST" &&
      req.headers.origin === "http://" + req.headers.host
    )
      disconnect();
  });
  app.server.once("listening", () => wake());
  async function send(b, payload) {
    assert(b.api === api, "后端地址已改变，请重新绑定");
    const res = await fetch(api + "/runner", {
      method: "POST",
      redirect: "error",
      headers: {
        authorization: "Bearer " + b.token,
        "content-type": "application/json",
      },
      body: JSON.stringify({ ...payload, device: b.device }),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      if (res.status === 403 && payload.action === "poll" && binding === b)
        disconnect();
      throw Error("同步失败");
    }
    return res.json();
  }
  async function tick() {
    if (busy || !binding || stopped) return;
    busy = true;
    const b = binding;
    let delay = 60000;
    try {
      const { task } = await send(b, { action: "poll" });
      if (!task || binding !== b) return;
      delay = 2500;
      const state = store.projects.find((p) => p.id === b.projectId);
      const id = task.id;
      assert(/^\d+-[a-f0-9-]{36}$/.test(id));
      const file = dir + "/" + id + ".proposal";
      const update = (status, progress, report) =>
        send(b, { action: "update", status, id, progress, report });
      const local = (route, data) =>
        dispatch(routes[route], { ...data, projectId: state.id });
      if (!state || b.config !== config(state)) {
        await update("blocked", "站点或 Agent 已变更，请重新关联");
        return;
      }
      let run = state.runs.find((r) => r.teamId === id);
      if (task.status === "queued" || task.status === "planning") {
        if (task.status === "queued")
          await update("planning", "正在读取页面并生成方案");
        const blind = !task.pr;
        const goal =
          task.goal ||
          (blind
            ? "检查主要标题和刷新后可见性"
            : "按 PR 变更检查相关流程及边界条件");
        const scope = blind ? "盲测回归" : "#" + task.pr;
        let proposal;
        try {
          proposal = await local("/generate", {
            goal,
            sites: task.sites,
            scope,
            blind,
            prs: blind ? [] : [task.pr],
          });
        } catch (e) {
          await update("blocked", e.message.slice(0, 160));
          return;
        }
        if (binding !== b) return;
        const { summary, pending, steps, changes } = proposal;
        const report = {
          summary,
          pending,
          changes,
          steps: steps.map(
            (s) => s.site + " · " + s.caseName + " · " + s.label,
          ),
        };
        if (!steps.length) {
          await update("blocked", "请补充登录或测试条件", report);
          return;
        }
        fs.writeFileSync(
          file,
          JSON.stringify({
            ...proposal,
            goal,
            sites: task.sites,
            scope,
            title: task.title,
          }),
          { mode: 0o600 },
        );
        await update("review", "等待发起人确认", report);
        return;
      }
      if (task.status === "approved") {
        if (!run) {
          if (!fs.existsSync(file)) {
            await update("blocked", "设备方案已失效，请重新创建");
            return;
          }
          try {
            const proposal = JSON.parse(fs.readFileSync(file));
            // Attach the cloud ID before persisting. Recovery can never create a second run.
            routes["/run"](
              {
                state,
                allRuns: () => store.projects.flatMap((p) => p.runs),
                base,
                sessions: forProject(state),
              },
              proposal,
            );
            run = state.runs[0];
            run.teamId = id;
            run.deadline = Number.MAX_SAFE_INTEGER;
            save();
          } catch (e) {
            await update("blocked", e.message.slice(0, 160));
            return;
          }
        }
        await update("running", "等待 Chrome 执行");
        fs.rmSync(file, { force: true });
      }
      if (!run) {
        await update("blocked", "找不到本机执行记录");
        return;
      }
      if (run.status === "waiting") await local("/approve", { id: run.id });
      if (!run.end || run.analyzing) {
        await update(
          "running",
          run.analyzing ? "正在分析失败原因" : run.step || "等待浏览器",
        );
        return;
      }
      const groups = caseReport(run);
      const report = {
        summary: run.summary,
        analysis: run.analysis,
        error: run.error,
        pending: run.pending,
        changes: run.changes,
        cases: groups.map((g) => ({
          name: g.name,
          status: g.status,
          reason: g.reason,
          attempts: g.attempts?.length,
        })),
        steps: run.results.map(
          (x) =>
            (x.skipped ? "跳过" : x.ok ? "通过" : "失败") +
            " · " +
            x.label +
            (x.error ? " · " + x.error : ""),
        ),
        images: [],
      };
      if (b.images) {
        const shots = run.results
          .filter((s) => s.shot)
          .sort((a, b) => Number(a.ok) - Number(b.ok))
          .slice(0, 3);
        for (const [index, s] of shots.entries()) {
          if (!/^\d+-\d+\.png$/.test(s.shot)) continue;
          try {
            const bytes = fs.readFileSync(dir + "/" + s.shot);
            if (bytes.length > 1500000) continue;
            await send(b, {
              action: "image",
              id,
              index,
              png: bytes.toString("base64"),
            });
            report.images.push(index);
          } catch {
            report.imageError = true;
          }
        }
      }
      await update(run.status, run.error || "执行结束", report);
    } catch {
      delay = 15000;
    } finally {
      busy = false;
      wake(binding === b ? delay : 0);
    }
  }
}
