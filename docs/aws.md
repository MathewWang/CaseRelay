# AWS 团队工作区

一套部署对应一个互相信任的团队。所有受邀成员都能查看项目名、仓库名、任务、方案、结果和共享截图。仅设备所有者能给自己的设备派单并确认自己的方案。设备关机后仍可查看云端报告，新任务等待设备上线。工作区展示最近 100 条任务。

## 管理员部署

准备 AWS CLI、zip、Node.js 22.13+ 和可创建模板所列资源及 IAM 执行角色的 AWS 身份。当前模板的浏览器连接策略使用 us-east-2。先核对 [控制台模板](../infra/aws.yml) 和 [团队模板](../infra/team.yml)，部署会产生费用。

```sh
npm ci
export AWS_PROFILE=your-profile AWS_REGION=us-east-2
aws sts get-caller-identity
npm run deploy:aws
npm run member -- alice
```

部署命令创建或更新 caserelay-mvp 和 caserelay-mvp-team 两个 CloudFormation 栈，输出 HTTPS 地址，并将本机工作区配置写入 .data。可用 CASERELAY_STACK 更改栈名前缀。成员脚本仅创建 Cognito 用户，关闭自助注册和邮件通知。将 .data/member-alice.txt 中的账号和永久密码通过安全方式交给本人，转存密码管理器后删除文件。不要分享整个 .data。新增成员不需要重新部署。

## 使用

1. 只查看结果时，直接打开 HTTPS 地址登录。执行测试的成员在自己的电脑上克隆仓库，运行以下命令。替换示例域名，只连接自己信任的工作区。部署电脑已保存工作区，可跳过 connect。

   ```sh
   npm ci
   npm run connect -- https://dexample.cloudfront.net
   npm start
   ```
2. 在 HTTPS 工作区选择「执行设备 → 连接本机 Agent」。允许 Chrome 访问本地网络，核对 macOS 确认框中的工作区域名，点击「允许连接」。无法使用系统弹窗时，请输入 Runner 终端的一次性配对码。Runner 离线时，启动后点击「重新检测」。
3. 直接在工作区填写项目名称、允许测试的站点及可选仓库。PR 测试需登录 gh 和 Codex。点击「保存并继续」。如需登录，点击「打开登录」，在单独窗口登录被测网站并定位到业务页，再回到工作区点击「使用会话」。核对项目后点击「确认关联项目」。同一台 Runner 可关联多个项目。在「执行设备 → 新建项目」创建下一个项目并配置，已关联的项目会保留。新建任务时选择执行项目，仓库、站点、登录会话与截图共享设置按项目独立。不同项目默认允许两个并发任务，可在「执行设备」选择 1–4 并保存。同一项目始终串行。调低上限时已有任务会继续，后续任务等待空位。解除设备会同时断开该设备的所有项目。保持 Runner 运行，重启可用 npm run runner。
4. 点击「新建任务」。PR 测试每次选择一个 PR 或填编号，请自行确保版本已部署。盲测回归可留空目标，只检查当前页面可见文字和刷新，不会提交表单。审阅后点击「本人确认并执行」。云端任务一直等待本人确认。本机独立任务沿用原来的超时策略。
5. 在任务详情查看结果。仅新建团队任务同步，旧记录留在本机。要停用设备，请在云端解除绑定并在本机断开连接。请先处理待确认任务，解绑不会把排队任务转交其他设备。

## 数据和成本

- CloudFront 通过 OAC 读取私有 S3 中的前端。Cognito 负责登录。API Gateway HTTP API 与 Lambda 处理任务和设备请求。DynamoDB 按需存储任务、设备和队列。设备空闲时约每分钟轮询一次，执行期间频率更高。控制台打开时也会请求数据。
- 仅本机运行 Chrome、gh 和 Codex。设备主动请求云端，无需公网入站端口。站点会话、设备令牌、源文件和原始补丁不作为报告上传。模型仍会按配置收到相关上下文。目标、步骤、错误、分析可能含页面内容或输入值，请使用隔离环境和可共享数据。
- 截图共享默认关闭。开启后每任务最多上传三张，每张最多 1,500,000 字节。私有截图桶配置 7 天生命周期，实际清理由 S3 异步完成。任务记录与本机数据不会同步过期。
- 请求、存储、流量和成员数都会影响账单，没有硬性费用上限。停用时先停止设备，按需备份数据，核对栈的保留策略和非空桶，再由管理员清理资源。只关闭网页不会停止云端计费。

## 自定义工作区域名

保留现有 DNS 服务。在 us-east-1 申请覆盖目标主机名的 ACM 公有证书，使用 DNS 验证，保留验证 CNAME 以支持自动续期。证书签发后执行以下命令，将示例值替换为自己的域名和证书 ARN。

```sh
CASERELAY_DOMAIN=tests.example.com \
CASERELAY_CERTIFICATE=arn:aws:acm:us-east-1:123456789012:certificate/example \
npm run deploy:aws
```

等 CloudFront 部署完成，在 DNS 中为该子域名添加 CNAME，指向控制台栈输出 DistributionOrigin 去掉 https:// 的主机名。工作区 API 同时允许原始 CloudFront 地址和新域名。部署电脑重启 Runner 后使用新地址，其他电脑先断开原绑定，再运行 npm run connect -- https://tests.example.com 并重新启动和配对。每台 Runner 仅接受配置中的精确来源。浏览器登录状态按域名隔离，首次切换需要重新登录工作区。

如需将正式工作区与本机调试数据隔离，可在项目目录执行 `export DATA_DIR=.data/production` 后再运行 connect 和启动命令。重启时使用相同的目录，例如 `DATA_DIR=.data/production npm run runner`。
