import { devices } from "./mobile/devices.js";
import { preflights } from "./mobile/preflight.js";
import { appSites, mobileSites } from "./domain/validation.js";
import { teamCache } from "./storage/team-cache.js";
import { prepareProjects } from "./domain/restore-projects.js";
import { planContext, restorePlan } from "./domain/cloud-plan.js";
import { isDeepStrictEqual } from "node:util";
import { scriptRecipe } from "./domain/script-recipe.js";
import { replyToTask } from "./agents/task-chat.js";
import { extendPlan } from "./domain/extend-plan.js";
import { validateSettings } from "./routes/projects.js";
import { replayPlan } from "./domain/replay.js";
import fs from "node:fs";
import { assert, selectedEnv } from "./domain/validation.js";
import { caseRetry } from "./domain/replay.js";
import { caseReport } from "./domain/cases.js";

// A runner pulls only its own work. Never send cookies, model credentials, source files or the PR patch.
export function attachWorker(
  app,
  {
    resolve,
    slots,
    dir,
    store,
    dispatch,
    routes,
    save,
    forProject,
    forPresets,
    base,
  },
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
  const inFlight = new Set();
  function link(p, images) {
    return {
      projectId: p.id,
      images,
      config: config(p),
      project: p.name,
      repo: p.env.repo,
      sites: ["web", "admin", ...mobileSites].filter((k) => p.env[k]),
    };
  }
  function persist(b) {
    fs.writeFileSync(bindingFile + ".tmp", JSON.stringify(b), { mode: 0o600 });
    fs.renameSync(bindingFile + ".tmp", bindingFile);
  }
  let configuring = false;
  async function configure(b, projects, limit) {
    assert(!configuring, "正在更新设备，请稍后重试");
    assert(
      Number.isInteger(limit) && limit >= 1 && limit <= 4,
      "请选择 1–4 个并发任务",
    );
    configuring = true;
    const previous = binding;
    try {
      await send(b, {
        action: "configure",
        limit,
        projects: projects.map(({ projectId, project, repo, sites }) => ({
          projectId,
          project,
          repo,
          sites,
        })),
      });
      assert(previous === binding, "已断开设备");
      const next = { device: b.device, token: b.token, api, projects, limit };
      persist(next);
      binding = Object.assign(b, next);
      slots.setLimit(limit);
      wake();
    } finally {
      configuring = false;
    }
  }
  let timer,
    busy = false,
    stopped = false;
  const config = (p) => JSON.stringify([p.id, p.env, p.agent]);
  if (binding) {
    slots.setLimit(binding.limit ?? 2);
    if (!binding.projects) {
      const p = store.projects.find((p) => p.id === binding.projectId);
      binding.projects = p
        ? [{ ...link(p, binding.images), config: binding.config }]
        : [];
    }
  }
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
      agentKind: project.agent.kind || "codex",
      canSwitchAgent: true,
      env: { web: env.web, admin: env.admin, repo: env.repo },
      mobile: project.mobile || {},
      sessions: forProject(project).sessionInfo(),
      expired: forProject(project)
        .list()
        .filter((p) => p.active && p.status === "expired")
        .map((p) => p.site),
      locked: forProject(project).locked,
      presets: forPresets?.(project).list() ?? [],
      linked: binding?.projects.map((p) => p.projectId) ?? [],
      limit: slots.limit,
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
  app.post("/team/presets", async (req) => {
    const project = selected(req);
    assert(project, "项目不存在");
    await dispatch(routes["/presets"], {
      projectId: project.id,
      action: req.body.action,
      id: req.body.id,
      site: req.body.site,
      name: req.body.name,
      username: req.body.username,
      password: req.body.password,
      keepPassword: req.body.keepPassword,
      note: req.body.note,
    });
    return metadata(project);
  });
  app.post("/team/create", async (req) => {
    assert(req.headers.origin === origin);
    const result = await dispatch(routes["/projects/create"], {
      projectId: store.projects[0].id,
      name: req.body.name,
    });
    return metadata(store.projects.find((p) => p.id === result.id));
  });
  app.post("/team/limit", async (req) => {
    assert(
      req.headers.origin === origin &&
        binding &&
        req.body.device === binding.device,
    );
    await configure(binding, binding.projects, req.body.limit);
    return { limit: slots.limit };
  });
  const mobileChecks = preflights();
  app.post("/team/mobile", async (req) => {
    const project = selected(req);
    const { action, site, id, kind, device } = req.body;
    assert(project, "未找到本机项目");
    const linked = binding?.projects.some((p) => p.projectId === project.id);
    if (linked) assert(device === binding.device, "请在关联的电脑上操作");
    if (action === "check") {
      assert(linked, "请在关联的电脑上检查设备");
      return mobileChecks.check(project, req.body);
    }
    assert(mobileSites.includes(site));
    if (action === "list") return devices.discovery(site);
    assert(action === "apps");
    return devices.withDevices(
      { [site]: { id, kind } },
      async (handles) => handles[site].apps,
    );
  });
  app.post("/team/setup", async (req) => {
    const project = selected(req);
    assert(project, "项目不存在");
    const { kind, device, agentOnly } = req.body;
    const checkBinding = () => {
      if (!agentOnly) return;
      assert(
        binding &&
          binding.device === device &&
          binding.projects.some((p) => p.projectId === project.id),
        "设备关联已变化，请重新打开执行设备",
      );
      assert(["codex", "antigravity"].includes(kind), "不支持的 Agent");
    };
    checkBinding();
    const { name, web, admin, repo } = agentOnly ? project.env : req.body;
    assert(
      typeof web === "string" &&
        typeof admin === "string" &&
        (web.trim() ||
          admin.trim() ||
          mobileSites.some(
            (k) =>
              (agentOnly
                ? project.mobile
                : (req.body.mobile ?? project.mobile))?.[k],
          )),
      "请配置至少一个网站或 App",
    );
    assert(
      !project.runs.some((r) => !r.end || r.analyzing),
      "项目有未完成任务，请稍后修改",
    );
    if (kind !== undefined && kind !== (project.agent.kind || "codex")) {
      const status = await dispatch(routes["/agent-status"], {
        projectId: project.id,
        kind,
      });
      assert(status.ok, status.version);
      checkBinding();
      assert(
        !project.runs.some((r) => !r.end || r.analyzing),
        "项目有未完成任务，请稍后修改",
      );
    }
    // A connection probe can take seconds. Use only the current local settings.
    const fields = agentOnly
      ? { projectId: project.id, kind, agentOnly: true }
      : {
          projectId: project.id,
          setupName: name,
          web,
          admin,
          repo,
          kind,
          mobile: req.body.mobile,
        };
    const previous = binding?.projects;
    const linked = previous?.find((p) => p.projectId === project.id);
    if (linked) {
      assert(req.body.device === binding.device, "请在关联该项目的电脑上修改");
      assert(!inFlight.has(project.id), "项目正在处理任务，请稍后修改");
      const next = validateSettings(store, project, new URL(base).port, fields);
      const updated = link(
        { ...project, ...next, env: next.env },
        linked.images,
      );
      // Confirm cloud metadata before changing local settings or clearing any sessions.
      await configure(
        binding,
        previous.map((p) => (p === linked ? updated : p)),
        slots.limit,
      );
    }
    try {
      await dispatch(routes["/settings"], fields);
    } catch (error) {
      if (linked) await configure(binding, previous, slots.limit);
      throw error;
    }
    return metadata(project);
  });
  app.post("/team/site", async (req) => {
    const project = selected(req);
    const { site, action } = req.body;
    assert(project && ["admin", "web"].includes(site) && project.env[site]);
    if (binding?.projects.some((p) => p.projectId === project.id)) {
      assert(req.body.device === binding.device, "请在关联该项目的电脑上登录");
      if (action === "capture")
        assert(
          !inFlight.has(project.id) &&
            !project.runs.some(
              (r) => !r.end && ["queued", "running"].includes(r.status),
            ),
          "项目正在运行，请稍后再保存会话",
        );
    }
    if (action === "cancel") {
      forProject(project).cancel(site);
      return metadata(project);
    }
    assert(["login", "capture"].includes(action));
    await dispatch(routes["/" + action], {
      projectId: project.id,
      site,
      current: true,
    });
    return metadata(project);
  });
  app.post("/team/cache", async (req) => {
    assert(
      req.headers.origin === origin &&
        binding &&
        binding.device === req.body.device,
    );
    return teamCache(
      store.projects,
      binding.device,
      dir,
      save,
      req.body.commit === true,
    );
  });
  app.post("/team/export", async (req) => {
    assert(
      req.headers.origin === origin &&
        binding &&
        binding.device === req.body.device,
    );
    return {
      projects: binding.projects.map((linked) => {
        const p = store.projects.find((p) => p.id === linked.projectId);
        assert(p && config(p) === linked.config, "请先更新设备项目配置");
        const { web, admin, repo, ios, android } = p.env;
        return {
          id: p.id,
          name: p.name,
          kind: p.agent.kind || "codex",
          web,
          admin,
          ...(ios ? { ios } : {}),
          ...(android ? { android } : {}),
          repo,
        };
      }),
    };
  });
  app.post("/team/restore", async (req) => {
    assert(
      req.headers.origin === origin && !binding && !configuring,
      "请连接全新且尚未关联的 Runner",
    );
    const { projects, device, token, limit } = req.body;
    assert(/^[a-f0-9-]{36}$/.test(device));
    const restored = prepareProjects(store, projects, new URL(base).port);
    assert(
      restored.every((p) => !fs.existsSync(dir + "/sessions/" + p.id + ".bin")),
      "已存在登录会话，请使用新的数据目录",
    );
    if (!token) return { ready: true };
    assert(/^[a-f0-9]{64}$/.test(token));
    await configure(
      { device, token, api },
      restored.map((p) => link(p, false)),
      limit ?? 2,
    );
    store.projects.splice(0, 1, ...restored);
    save();
    return { projectId: restored[0].id };
  });
  app.post("/team/connect", async (req) => {
    assert(req.headers.origin === origin);
    const { projectId, device, token, images } = req.body;
    const p = store.projects.find((x) => x.id === projectId);
    assert(
      p &&
        (p.env.admin || p.env.web || p.env.ios || p.env.android) &&
        /^[a-f0-9-]{36}$/.test(device),
    );
    if (binding) {
      assert(
        binding.device === device,
        "设备已属于另一个工作区账号，请先解除关联",
      );
      assert(
        !binding.projects.some((q) => q.projectId === p.id),
        "该项目已关联",
      );
      await configure(
        binding,
        [...binding.projects, link(p, images === true)],
        slots.limit,
      );
    } else {
      assert(/^[a-f0-9]{64}$/.test(token));
      await configure(
        { device, token, api },
        [link(p, images === true)],
        req.body.limit ?? slots.limit,
      );
    }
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
  let chatting = false;
  async function answer(b, q) {
    const p = store.projects.find((x) => x.id === q.projectId);
    let text = "该项目未连接，请检查执行设备。";
    const agent = p?.agent.kind === "antigravity" ? "Antigravity" : "Codex";
    if (
      p &&
      b.projects.some((x) => x.projectId === p.id && x.config === config(p))
    ) {
      try {
        text = await replyToTask(resolve(p.agent.kind), p.agent, q);
      } catch {
        text = "未能获取回复，请检查本机 Agent 的登录状态和额度后重试。";
      }
    }
    if (binding === b && !stopped)
      await send(b, {
        action: "answer",
        questionId: q.id,
        id: q.taskId,
        text,
        agent,
      });
  }
  async function tick() {
    if (busy || !binding || stopped) return;
    if (configuring) return wake(1000);
    busy = true;
    const b = binding;
    let delay = 60000;
    try {
      if (!b.limit && b.projects.length)
        await configure(b, b.projects, slots.limit);
      const { tasks, question } = await send(b, {
        chat: !chatting,
        action: "poll",
        multi: true,
        cloudPlans: true,
        mobile: true,
        dataPolicy: 1,
        separateStart: true,
        scenarios: true,
        used: slots.used,
      });
      if (binding !== b || stopped) return;
      if (question && !chatting) {
        chatting = true;
        void answer(b, question)
          .catch(() => {})
          .finally(() => {
            chatting = false;
            wake();
          });
      }
      if (!tasks?.length) return;
      if (configuring) {
        delay = 1000;
        return;
      }
      delay = 2500;
      let taken = 0;
      for (const task of tasks) {
        const pid = task.projectId ?? b.projects[0]?.projectId;
        if (inFlight.has(pid)) {
          taken++;
          continue;
        }
        if (task.status !== "running" && taken >= slots.limit) continue;
        const planning = ["queued", "planning"].includes(task.status);
        if (planning && !slots.acquire(pid)) continue;
        taken++;
        inFlight.add(pid);
        void processTask(b, task, pid)
          .catch(() => {
            /* next poll retries persisted state */
          })
          .finally(() => {
            if (planning) slots.release(pid);
            inFlight.delete(pid);
          });
      }
    } catch {
      delay = 15000;
    } finally {
      busy = false;
      wake(binding === b ? delay : 0);
    }
  }
  async function processTask(b, task, pid) {
    const project = b.projects.find((p) => p.projectId === pid);
    const state = store.projects.find((p) => p.id === pid);
    const id = task.id;
    assert(/^\d+-[a-f0-9-]{36}$/.test(id));
    const file = dir + "/" + id + ".proposal";
    let run;
    const update = (status, progress, report) =>
      send(b, {
        action: "update",
        instruction: task.instruction,
        liveCase: status === "running" ? run?.liveCase : undefined,
        status,
        id,
        progress,
        report,
      });
    const local = (route, data) =>
      dispatch(routes[route], { ...data, projectId: state.id });
    if (!state || !project || project.config !== config(state)) {
      await update("blocked", "站点或 Agent 已变更，请重新关联");
      return;
    }
    if (task.recoveryError) {
      await update("blocked", task.recoveryError);
      return;
    }
    const restore = (blind) =>
      restorePlan(task, state.env, forProject(state), b.token, blind);
    run = state.runs.find((r) => r.teamId === id);
    if (task.status === "queued" || task.status === "planning") {
      if (task.status === "queued")
        await update(
          "planning",
          task.sourceId ? "正在读取原用例" : "正在读取页面并生成方案",
        );
      const blind =
        task.readOnlyBlind === true ||
        (!task.pr &&
          !task.routineId &&
          !task.dataPlan &&
          !task.presetId &&
          !task.goal?.trim() &&
          !task.parentId);
      const goal =
        (task.instruction
          ? [task.goal, "追加要求：" + task.instruction].join("。")
          : task.goal) ||
        (blind
          ? "检查主要标题和刷新后可见性"
          : task.dataPlan
            ? "按构造说明验证完整业务流程并清理测试数据"
            : "按 PR 变更检查相关流程及边界条件");
      const scope =
        task.routineTitle ||
        (task.parentId
          ? task.title
          : blind
            ? "盲测回归"
            : task.pr
              ? "#" + task.pr
              : "自建数据回归");
      let proposal;
      try {
        if (task.cloudPlan) proposal = restore(blind);
        else if (
          task.parentId &&
          Number.isInteger(task.retryIndex) &&
          !task.instruction &&
          !task.dataPlan
        ) {
          const source = state.runs.find((r) => r.teamId === task.parentId);
          proposal = caseRetry(
            source,
            task,
            state.env,
            forProject(state).revisions(),
            blind,
          );
        } else if (task.sourceId) {
          assert(/^\d+-[a-f0-9-]{36}$/.test(task.sourceId));
          const prior = dir + "/" + task.sourceId + ".proposal";
          const source =
            state.runs.find((r) => r.teamId === task.sourceId) ??
            (fs.existsSync(prior) ? JSON.parse(fs.readFileSync(prior)) : null);
          proposal = replayPlan(
            source && task.baseInputs
              ? { ...source, plan: task.baseInputs }
              : source,
            task,
            state.env,
            forProject(state).revisions(),
            blind,
          );
        } else
          proposal = await local("/generate", {
            dataPlan: task.dataPlan,
            presetId: task.presetId,
            goal,
            sites: task.sites,
            scope,
            blind,
            prs: task.pr ? [task.pr] : [],
            caseLimit: task.batch || task.parentId ? 1 : 2,
            supplement: !!task.parentId,
            scriptCheck: task.scriptCheck,
            scriptNote: task.scriptNote,
            discovery: task.discovery,
            loadScope: task.loadScope,
            originalSha: task.originalSha,
          });
        if (task.scenarios?.length)
          proposal = await extendPlan(proposal, task, (feedback) =>
            local("/generate", {
              sites: task.sites,
              goal: feedback.title,
              scope: task.routineTitle,
              feedback,
              caseLimit: 1,
            }),
          );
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
        inputs: steps,
        blind: proposal.blind ?? blind,
        context: planContext(
          proposal.env,
          proposal.versions,
          proposal.blind ?? blind,
          b.token,
        ),
        steps: steps.map((s) => s.site + " · " + s.caseName + " · " + s.label),
      };
      if (!steps.length) {
        const reason = proposal.needsLogin?.length
          ? "请先登录" +
            proposal.needsLogin
              .map((k) => (k === "admin" ? "运营后台" : "Web"))
              .join("、") +
            "，再重新生成"
          : proposal.planError ||
            (task.parentId && summary?.slice(0, 160)) ||
            "暂无可执行用例，请根据待补充项调整测试目标或数据";
        await update("blocked", reason, report);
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
      const ack = await update(
        "review",
        pending.length
          ? `可审阅 ${steps.length} 步，另有 ${pending.length} 项待补充，不影响本次执行`
          : "等待发起人确认",
        report,
      );
      if (ack.storedPlan) fs.rmSync(file, { force: true });
      return;
    }
    if (task.status === "approved") {
      if (!run) {
        const planId = task.planRef || id;
        assert(/^\d+-[a-f0-9-]{36}$/.test(planId));
        const planFile = dir + "/" + planId + ".proposal";
        if (!task.cloudPlan && !fs.existsSync(planFile)) {
          await update(
            "blocked",
            "旧方案缺少环境校验记录，请重跑原用例并重新确认",
          );
          return;
        }
        try {
          if (task.cloudPlan) {
            const session = forProject(state);
            const { context, blind, summary, pending, changes } =
              task.cloudPlan;
            const current = planContext(
              selectedEnv(state.env, task.sites),
              session.revisions(),
              blind,
              b.token,
            );
            if (!context || current.session !== context.session) {
              assert(!session.locked, "请先恢复登录会话");
              assert(
                !context || context.sites === current.sites,
                "站点或仓库已变更，请重新生成",
              );
              if (!task.routineId) {
                const inputs = task.planInputs;
                return update(
                  "review",
                  "设备或会话已变化，请重新确认用例后再开始",
                  {
                    context: current,
                    inputs,
                    blind,
                    summary,
                    pending,
                    changes,
                    steps: inputs.map(
                      (s) => s.site + " · " + s.caseName + " · " + s.label,
                    ),
                  },
                );
              }
            }
          }
          const proposal = task.cloudPlan
            ? {
                ...restore(false),
                sites: task.sites,
                scope: task.routineTitle || task.title,
                goal: task.goal || "执行已确认的团队用例",
              }
            : JSON.parse(fs.readFileSync(planFile));
          if (task.dataPlan === scriptRecipe && task.planInputs)
            assert(
              isDeepStrictEqual(proposal.steps, task.planInputs),
              "本机剧本方案与已确认版本不一致，请重新生成",
            );
          if (task.planInputs) proposal.steps = task.planInputs;
          proposal.title = task.title;
          proposal.dataPlan = task.dataPlan || "";
          if (task.presetId) proposal.presetId = task.presetId;
          // Attach the cloud ID before persisting. Recovery can never create a second run.
          const required = appSites(proposal.steps);
          const targets = required.length
            ? mobileChecks.consume(task, required)
            : undefined;
          routes["/run"](
            {
              state,
              allRuns: () => store.projects.flatMap((p) => p.runs),
              base,
              sessions: forProject(state),
              presets: forPresets?.(state),
            },
            proposal,
          );
          run = state.runs[0];
          if (targets) {
            run.mobile = targets;
            run.mobileEvidence = !!project.images;
          }
          run.teamId = id;
          run.approval = "本人确认";
          save();
        } catch (e) {
          await update("blocked", e.message.slice(0, 160));
          return;
        }
      }
      await update(
        "running",
        run.mobile ? "等待移动设备执行" : "等待 Chrome 执行",
      );
      if (task.cloudPlan || !task.routineId) fs.rmSync(file, { force: true });
    }
    if (!run) {
      await update(
        "blocked",
        "执行记录丢失，为避免重复提交已停止。请先核对上次执行结果再重跑",
      );
      return;
    }
    if (run.status === "waiting") {
      run.approval = "本人确认";
      run.status = "queued";
      save();
    }
    if (!run.dataPlan && run.liveCase && run.liveCase === task.skipCase)
      run.skipCase = task.skipCase;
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
      mobile: run.mobileReport,
      analysis: run.analysis,
      error: run.error,
      pending: run.pending,
      changes: run.changes,
      cases: groups.map((g) => ({
        name: g.name,
        status: g.status,
        reason: g.reason,
        attempts: g.attempts?.length,
        start: g.start,
        end: g.end,
        trace: g.attempts?.map((a) => {
          const setup = a.setup?.find((s) => !s.ok);
          const pos = a.results?.findIndex((s) => !s.ok && !s.skipped) ?? -1;
          const error = setup || a.results?.[pos];
          return {
            status: a.status,
            setup: setup ? true : undefined,
            step: !setup && pos >= 0 ? pos + 1 : undefined,
            category: error?.category,
            reason: error?.error?.slice(0, 180),
          };
        }),
      })),
      steps: run.results.map((x) => {
        const diag = [
          ...(x.diagnostics?.networkErrors || []).slice(0, 2),
          ...(x.diagnostics?.consoleErrors || []).slice(0, 1),
        ];
        return (
          (x.skipped ? "跳过" : x.ok ? "通过" : "失败") +
          " · " +
          x.label +
          (x.error ? " · " + x.error : "") +
          (diag.length ? " [" + diag.join("; ") + "]" : "")
        );
      }),
      images: [],
      imageSteps: {},
    };
    if (project.images) {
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
          report.imageSteps[index] = run.results.indexOf(s);
        } catch {
          report.imageError = true;
        }
      }
    }
    const ack = await update(
      run.status,
      run.status === "partial"
        ? `已通过 ${groups.filter((g) => g.status === "passed").length} 条 · 待补充 ${run.pending.length} 项`
        : run.error || "执行结束",
      report,
    );
    if (ack.storedResult) {
      run.syncedDevice = b.device;
      run.cloudSyncedAt = Date.now();
      save();
    }
  }
}
