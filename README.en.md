# CaseRelay

[简体中文](README.md) · [Local demo](#local-demo) · [Team setup](#team-setup) · [Mobile](docs/mobile.md) · [Architecture](docs/architecture.md) · [Apache 2.0](LICENSE)

CaseRelay is an open-source AI tool for end-to-end testing. Pick a GitHub pull request or describe a goal, such as “Open the product list, select the first item and check that its details load.” Your local agent explores the interface and proposes test cases. Review and edit the steps, then run the same approved cases whenever you need a regression check.

**Teams share tasks and reports in AWS. Tests run on the computer of the person who starts them.** The local Runner uses your Codex or Antigravity CLI, drives Chrome through Playwright and connects to iOS and Android devices through Agent Device.

![CaseRelay team dashboard showing reusable checks and recent runs with sample data](docs/workspace.png)

The interface and detailed guides are in Chinese. The instructions below include the labels you will see on screen.

## Local demo

Install Node.js 22.13+, npm and Google Chrome. The full desktop flow has been tested on macOS. The bundled demo requires no AI account, GitHub credentials or AWS resources.

```sh
git clone https://github.com/MathewWang/CaseRelay.git
cd CaseRelay
npm ci
npm start
```

1. Open the [local workspace](http://127.0.0.1:4317/). Choose **试跑 Banner 流程**. If you already have tasks, choose **新建任务 → 内置示例**.
2. Select **仅做基础检查 → 创建并等待确认**. Review the steps and select **确认用例** to save them.
3. Select **开始测试** to run the checks. The report shows the banner being published, displayed, removed and cleaned up. Enable **启用示例缺陷** before creating another task to inspect a failure and its screenshots.

For your own website, open **项目设置** to configure the site and an optional GitHub repository. Under **新建任务 → 固定站点**, select **PR / 指定目标** for a PR or a specific goal, or **盲测回归** for a read-only check. See the [local browser guide](docs/local.md) for sessions, navigation and single-case retests.

## Team setup

To read reports, sign in to your team's HTTPS workspace with the member account issued by your administrator. No local installation is required. To host a workspace, review [AWS deployment and costs](docs/aws.md) first.

To run tests, install and sign in to Codex CLI or Antigravity CLI on the execution computer. For PR testing, authenticate GitHub CLI with access to the repository. In the cloned repository, replace the example URL with your trusted workspace address. Skip `npm run connect` if you deployed or already connected to this workspace on this computer.

```sh
npm ci
npm run connect -- https://tests.example.com
npm start
```

1. Keep the Runner running. In the HTTPS workspace, choose **执行设备 → 连接本机 Agent**. Allow local network access in Chrome, check the origin and approve the connection. You can also use the one-time code printed by the Runner.
2. Open the project menu and choose **创建项目 → 创建并配置**. Configure a website, an installed app or both. Add a repository (`owner/repo`) for PR testing. Select **保存并继续**.
3. For each website that requires a session, select **打开登录**, sign in and navigate to the starting page. Leave that window open, return to CaseRelay and select **使用会话**. Finish with **确认关联项目**.
4. Select **新建任务** and choose the targets. Generating cases opens the selected websites or apps, so prepare test accounts and devices first.

After a restart, run `npm run runner` with the same data directory. After a code upgrade, run `npm ci` and `npm start`. See [device migration](docs/aws.md#换机操作) for moving to another computer.

### Choose the test scope

| Goal                   | Workflow                                                                                                                                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Check a PR             | Select **PR 测试** and choose a PR or enter its number. CaseRelay uses the patch and current UI. Deploy the revision yourself before testing.                                                                     |
| Cover a day of changes | [Group PRs by merge or creation date](docs/aws.md#按日期回归) in UTC+8 and select **全选当天**. Each PR gets a separate plan and report. Batch approval and batch execution are separate actions.                 |
| Run without a PR       | Choose **回归测试**. Enter a specific goal or leave it blank to sample the current page. Rerun a saved set to catch content that disappeared since the last review.                                               |
| Create disposable data | For supported browser workflows, select **创建测试数据** and describe how to create, identify and clean up each new record. Review the [write restrictions](docs/test-data.md) first.                             |
| Test an app            | Select an installed app on a [physical device or simulator](docs/mobile.md). App-only projects can omit website URLs. Actions are limited to opening, reopening, read-only navigation, scrolling and text checks. |

### Review, run and reuse

- **Review** each case, deselect unwanted checks and edit steps or expectations. **确认用例** saves the selection. **开始测试** starts execution.
- **Reuse** a task with **转为固定任务**, or create one under **我的固定任务 → 固定**. The play button runs the approved set on demand. **执行历史** shows earlier runs. There is no automatic schedule.
- **Update** a set with **编辑用例 → 保存用例**. Earlier results are preserved. **重新生成** asks the agent for a new draft. The approved version remains available while you review it. To add a scenario from feedback or a redacted screenshot, use **管理 → 补充场景**.

### Diagnose and share a failure

Expand a case to see the failing step, expected outcome, actual result and available evidence. Retryable cases get up to three attempts in total. Missing prerequisites can block execution. Skipped checks are counted separately.

Use **Agent 对话** to ask about a run while the execution computer is online. To share one case, choose **分享给 AI**, review the text and select **确认生成链接**. Anyone with the [report link](docs/aws.md#单条用例报告与外部分享) can read that snapshot without signing in. It expires after seven days and can be revoked earlier.

## Troubleshooting

- **A project name is taken but missing from the dashboard.** On the original computer, select **执行设备 → 关联本机项目 → 选择本机项目**. Pick the saved name and finish linking it.
- **Switch agents.** Use **执行设备 → 本机 Agent → 切换使用**. The project, sessions and cases stay linked. See [agent support](docs/aws.md#切换本机-agent).
- **Refresh a website session.** Open **项目设置与登录 → 重新登录**. To test the sign-in flow itself, save a dedicated test account and select **测试账号预设** when creating the task. The Runner fills the credentials locally.
- **A phone is offline.** Only approved steps targeting an app trigger a device check at start. Wait for the phone, use a simulator on the same platform for this run, or cancel and keep the saved cases.

## Data and permissions

The Runner defaults to `.data/`. Website sessions and test account presets are encrypted on macOS. SQLite records and local screenshots can contain sensitive data. Keep the directory private.

Model calls use your account quota and may include goals, UI text, controls, PR patches, selected source excerpts and failure details. Codex can also receive redacted layout images and feedback screenshots. The Antigravity adapter currently accepts text only.

Team members can see shared tasks, reports and task conversations. Execution screenshot sharing is off by default. If enabled, up to three images per task are uploaded with a seven-day cloud lifecycle. Use isolated environments and dedicated test accounts. Keep passwords, verification codes and keys out of task descriptions.

## Development

`npm run check` runs type checks, unit tests and the build. `npm test` adds desktop integration tests and requires Chrome, a graphical desktop and the system keychain.

[Contributing](CONTRIBUTING.md) · [Architecture and Runner SDK](docs/architecture.md) · [Changelog](CHANGELOG.md) · [Apache License 2.0](LICENSE)
