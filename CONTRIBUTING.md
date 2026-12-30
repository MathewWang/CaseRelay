# 贡献指南

安装 Node.js 22.13+，在项目根目录执行 `npm ci`。先跑 `npm run check`，再查看[架构说明](docs/architecture.md)定位要修改的模块。

## 本地开发

```sh
PORT=4320 DATA_DIR="$(mktemp -d)" npm start
```

打开 [隔离工作区](http://127.0.0.1:4320/)。这个命令适用于 macOS 或 Linux，临时目录由开发者管理。前端开发时可在第二个终端运行 `npm run build -- --watch`，构建后刷新页面。后端修改需要重启服务。先等测试任务结束，避免中断运行。

| 命令 | 用途 |
| --- | --- |
| `npm run test:unit` | 运行规则、调度、HTTP 和规划测试 |
| `npm run check` | 类型检查、单元测试、Vite 构建。GitHub Actions 对 Node 22、24 执行这条命令 |
| `npm test` | 追加 10 组 Chrome 集成测试，使用本地模拟站点、模型和 PR，可能弹出登录窗口并访问系统钥匙串 |
| `npm run test:cases` | 单独验证自动重试、阻塞、继续执行和单例重测 |
| `npm run test:agent`、`npm run test:pr`、`npm run test:navigation` | 明确调用已登录的 Codex CLI，可能消耗模型额度 |

集成测试使用固定本机端口，不要同时启动两份相同的测试。只排查一个模拟场景时先执行 `npm run build`，再运行例如 `node tests/integration/pr-smoke.js`。默认不调用真实模型。

## 提交前

- 一个改动只处理一个明确的问题。说明复现步骤、行为变化和已运行的测试。
- 修改重试或会话时，补充包含失败路径的回归测试。新增浏览器动作时同步更新规划、服务端校验、执行、审阅文案及测试。
- 使用项目的 Prettier 格式化改动。不要提交构建输出、个人配置、真实 PR 补丁、登录会话或包含真实业务数据的截图。
- 报告问题时使用可公开的最小示例。涉及凭据或私有站点的内容先脱敏。
