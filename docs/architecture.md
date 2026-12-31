# CaseRelay 架构

本机 Runner 采用模块化单体。测试由发起人的电脑执行，本地进程负责 HTTP、队列和 Chrome 的生命周期。这样首次安装不依赖数据库、消息队列或云服务。同一个数据目录只允许一个服务实例操作，队列按项目串行调度，跨项目共享并发上限。

```mermaid
flowchart LR
  UI[Vue 工作区] --> HTTP[Fastify]
  HTTP --> API[项目、账号、规划、任务路由]
  API --> GH[GitHub CLI]
  API --> Planner[规划器]
  Planner --> Provider[Codex 或测试替身]
  API --> Rules[方案校验和用例规则]
  API --> Queue[按项目调度]
  Queue --> Runner[用例执行器]
  Runner --> Rules
  Runner --> Chrome[Playwright / Chrome]
  Runner --> Mobile[Agent Device / iOS 与 Android]
  API --> Sessions[项目会话]
  Sessions --> Chrome
  Sessions --> Vault[加密快照与系统钥匙串]
  API --> Store[SQLite 项目和任务]
  Runner --> Store
```

## 从改动找到入口

| 想改什么 | 从哪里开始 | 回归入口 |
| --- | --- | --- |
| 项目切换、配置、登录账号 | `web/src/settings/`、`src/routes/projects.js`、`src/routes/accounts.js` | `test:projects`、`test:sessions` |
| 任务范围、PR 选择、方案审阅 | `web/src/tasks/`、`src/routes/planning.js`、`src/integrations/github.js` | `tests/unit/planning.test.js` |
| 模型调用、提示词、输出结构 | `src/agents/codex.js`、`src/agents/planner.js` | `tests/integration/agent-smoke.js` |
| 允许的动作和浏览器定位 | `src/domain/plan.js`、`src/browser/actions.js`、`src/browser/navigation.js` | `tests/integration/navigation-smoke.js` |
| 超时审批、失败重试、重测前置 | `src/runner/queue.js`、`src/runner/cases.js`、`src/domain/cases.js` | `tests/unit/runner.test.js`、`test:cases` |
| 截图、摘要、详情 | `src/runner/steps.js`、`web/src/report/` | `tests/integration/smoke.js` |
| 存储和旧数据兼容 | `src/storage/` | `test:projects`、`test:sessions` |

## 模块边界

- Vue 3 单文件组件使用 TypeScript。跨界面的项目快照、抽屉和轮询状态放在 `workspace.ts`，未提交草稿归向导管理。HTTP 响应类型集中在 `api.ts` 和 `types.ts`。Vite 将前端打包到 `dist/`，Fastify 同源提供页面与 API。
- 后端使用 Node.js 原生 ES 模块。`server.js` 只负责启动，`src/app.js` 装配外部依赖、项目视图和队列。`src/http.js` 负责本机请求校验、JSON 解析、静态资源和截图访问检查。路由按业务拆分，返回值会直接响应。没有返回值的写操作由分发器保存、触发调度并返回项目视图。
- `domain/` 只处理普通数据，禁止依赖 Fastify、Playwright、磁盘或模型。`executeCases` 通过参数获得页面准备、清理、执行步骤和保存函数。测试可用内存实现验证三次上限。
- `browser/` 负责实际页面操作、导航和会话。`storage/` 管理状态文件与加密快照。登录凭据不进入任务 JSON。任务报告、截图和用户输入仍可能含有敏感数据。
- Agent 提供结构化建议。服务端在生成和用户编辑提交后校验动作和站点，执行器通过浏览器操作目标应用。数据来源、授权和副作用需要由使用者审阅。

## 一个任务如何结束

1. `/generate` 探查选中站点并组合可选的 PR 补丁。缺少条件的用例进入 pending，不计入已测数量。
2. `/run` 校验配置与会话版本，创建 waiting 任务。`/approve` 或超时进入 queued。只有 waiting 可以取消。
3. 本机执行队列按任务编号选取可运行项目，跳过已占用的项目。首次尝试计入三次上限，通过即停止。前置未完成属于阻塞。独立用例可以继续，单项重测创建关联新任务并保留原证据。
4. 结果优先级依次为 failed、blocked、partial、passed。失败分析异步补充。服务重启会将中断的 running 标记为 blocked，避免自动重复有副作用的操作。

## 独立 Runner 与 Agent SDK

`npm run build` 后可单独运行 `npm run runner`。浏览器与 Runner 的本机接口保持一致，[云端工作区](aws.md)使用受信任的单一来源和可撤销令牌。配对不依赖公开本地端口。SDK 可在源码仓库内直接导入，尚未发布到 npm。

```js
import { defineProvider, startRunner } from "./src/sdk.js";
import * as adapter from "./src/agents/codex.js";

const runner = await startRunner({
  provider: defineProvider(adapter),
  port: 4317,
  dir: ".data",
});
console.log(runner.url);
```

适配器应返回符合 schema 的结果。盲测通过 picks 从有限候选文本中选择断言，浏览器操作由本机规则生成。菜单导航、PR 规划与失败摘要共用 invoke 接口。

## 接入另一个 Agent

将受信任的本地适配器传入 `createApp({port, dir, provider})`。可运行示例见 [模拟服务](../tests/fixtures/server.js)。

| 方法 | 输入和返回 |
| --- | --- |
| `connection()` | 异步返回 `{ok, version}`，用于连接检查 |
| `invoke(config, prompt, schema)` | 根据配置、提示词和 JSON Schema 返回已解析对象，支持菜单选择、步骤规划和失败摘要。调用失败抛出可公开的错误信息 |

新增适配器应限制调用时长和输出体积，并避免记录提示词、密钥或原始网页。先用模拟数据覆盖菜单、不可执行方案和失败分析，再验证真实模型。当前实现是启动时注入单个适配器。界面的配置字段、提示文案和默认适配器仍针对 Codex。远程 Agent 注册、多用户认证和任务分发留待后续设计。

## 数据兼容

`PORT` 默认 4317，`DATA_DIR` 默认当前目录下的 `.data`。项目配置与任务按独立记录写入 caserelay.sqlite，使用事务更新。首次启动时若数据库内无项目，从旧版 state.json 导入并保留原文件。后续以 SQLite 为准。会话按项目分文件，解密失败时保留原件。扩展状态字段时为历史记录提供默认值并添加迁移测试。不要让两个端口共用同一目录。

## 团队任务

[云端 API](../cloud/index.mjs) 使用 Cognito 身份识别成员，设备用独立令牌领取自己的任务。DynamoDB 事务同时更新任务和设备队列，条件写入避免过期状态覆盖确认和取消。等待审阅时任务退出执行队列，发起人确认后重新入队。

[设备进程](../src/team-worker.js) 通过出站 HTTPS 轮询。完整方案暂存本机，确认后以团队任务 ID 关联 SQLite 记录，恢复时复用已有记录。浏览器配对码仅能兑换一次，有效期一分钟。工作区在系统确认或终端配对后直接访问本机配置、站点登录、绑定、唤醒和 GitHub 选择接口。仅允许配置的精确来源。站点密码在单独的 Chrome 窗口输入，工作区只获取已保存会话的站点标识。详见[部署与数据边界](aws.md)。

### 多项目并发

同一设备的项目共用一份设备凭据。设备轮询一次即可取得多个项目的工作，云端以设备 ID 和项目 ID 匹配任务。旧设备升级时保留原项目，缺少项目 ID 的旧任务仍交给首个项目。设备本机配置记录每个项目的配置快照与截图权限，云端仅接收名称、仓库、站点类型和项目 ID。

[并发控制](../src/runner/slots.js) 对团队方案生成与浏览器执行共用一组名额。默认两个，可配置一到四个。每个活动项目占用一个名额，等待人工确认不占用。调低上限允许现有任务完成。每个执行任务独立启动 Chrome，站点会话使用项目对应的加密存储。不同项目若使用同一业务账号和数据，仍需避免互相覆盖。

### 规划失败与恢复

PR 方案的 48 步上限包括每次打开页面后自动重放的菜单操作。整体验证失败时，按连续用例名分组，保留能通过校验的完整用例。跳过无效用例后，后续用例必须能独立打开站点并完成可见性验证。未纳入的用例在审阅时列为待补充。

模型给出了步骤但全部校验失败时，使用同一份页面信息请求一次精简方案，可能额外消耗个人模型额度。若模型明确没有可执行步骤，则保留缺失条件，不反复尝试。发起人可从阻塞详情进入「调整并重新生成」，核对原范围后创建新任务。历史任务保留，执行仍需本人确认。

### 按日期选择 PR

工作区将北京时间日界转换为左闭右开的 UTC 时间范围。本机通过 gh 搜索合并或创建日期，分页读取，遇到超过 1000 条的时间窗口时按秒拆分。搜索未完成、页间计数变化或结果缺失时阻止全选。每个 PR 使用独立任务，保留原有规划预算和审批约束。

批次分片提交，每片最多 50 个任务。DynamoDB 事务同时新增任务与队列记录。批次标识包含用户、设备、项目、日期类型和提交随机数的摘要，任务键以批次标识开头，后缀为片内索引加偏移量。提交中断时保持当前表单不变并重试即可复用标识。批次视图按前缀分页，不受首页最近 100 条的限制。
