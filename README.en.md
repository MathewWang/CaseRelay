# CaseRelay

CaseRelay turns a pull request or a test goal into reviewable browser checks. It can also create read-only regression checks from the visible text of a page without a PR. The runner uses Chrome on the initiating computer.

## Run locally

Install Node.js 22.13+ and Google Chrome. The full desktop flow has been tested on macOS.

```sh
npm ci
npm start
```

Open [CaseRelay](http://127.0.0.1:4317/). For an offline demo, choose **试跑 Banner 流程**, **仅做基础检查**, **创建并等待确认**, **确认用例**, then **开始测试**. The interface is currently in Chinese.

- **PR testing** requires authenticated GitHub and Codex CLIs. Configure the repository and test site under **项目设置**. Select up to five PRs and review the proposed steps. The runner does not deploy the PR or verify the live revision.
- **Blind regression** uses **新建任务 → 固定站点 → 盲测回归**. It selects visible labels to check after opening and refreshing the page. It falls back to local rules if the model is unavailable. A new plan samples the current page. Rerun a saved task to compare against an earlier baseline.
- **Optional AWS hosting** serves the static console from CloudFront and private S3. Invited members share plans and reports. Each member can dispatch single-PR checks, daily batches grouped by merge or creation date (UTC+8), manually triggered [recurring checks](docs/aws.md#固定任务), or blind checks to their own paired runner. Cloud tasks require explicit approval. Screenshot sharing is opt-in. Review [deployment and costs](docs/aws.md) before provisioning resources.

Use authorized test sites and disposable data. Confirmation saves a plan. Execution requires a separate Start action, including for local tasks and retries. A case can run up to three times. Model requests can include PR patches, page content, selected source files and step results. Do not share the local data directory. Session snapshots are encrypted, while screenshots and SQLite records are ordinary local files.

Run `npm run check` for type checks, unit tests and build, or `npm test` for the desktop integration suite with simulated model and GitHub responses. See [Contributing](CONTRIBUTING.md), [Architecture](docs/architecture.md) and [Apache License 2.0](LICENSE).
