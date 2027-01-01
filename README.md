# dsh-session-renamer

DSH Web 插件（DSH 0.4+）：会话标题右侧加一个「总结命名」按钮 —— 用 DSH 的**会话标题模型**
把整段对话总结成一句话，写成会话标题（顶栏和侧栏会通过官方 title 投影自动更新）。
用哪个模型由 profile 的 `auxiliary-model-session-title` 行决定：默认 `auxiliary` 用共享辅助模型，
设为 `primary` 时跟随该会话当前使用的模型。

## 它做了什么

- **客户端**（`lib/client.js`）：往官方插槽 `conversation.session.header.utilities` 注册一个按钮；
  点击时 `POST api/dsh-session-namer/name {sessionId}` 拿 `jobId`，然后每 700ms 轮询
  `GET api/dsh-session-namer/name?jobId=…` 直到拿到标题；按钮上显示「总结中… / 已重命名：xxx / 失败：…」。
  路径是**不带前导斜杠的相对形式**（官方客户端同款，由 `document.baseURI` 解析）：
  子路径部署（`--public-url http://host/dsh/`）下自动带上 `/dsh/` 前缀；绝对路径在这种
  部署下会丢前缀而 404（0.1.5 的教训）。桌面壳（`dsh-app://app`）与根路径部署不受影响。
- **宿主**（`lib/index.js`）：POST 只做参数与会话校验后**立刻返回 202 + jobId**，总结在后台跑，
  结果写进内存 job（保留 10 分钟，懒清理）。
  - **鉴权与桌面兼容**：不再自己调用 `ctx.connection.requestRejection()`（DSH 0.2.2-rc.2 已删除它；
    继续调用会在宿主 handler 里抛异常，被 webServer 统一回成裸 `HTTP 400`，且请求到不了命名逻辑）。
    现在用 `ctx.connection.fetch.register()` 把唯一的精确路由挂在共享 `/api` 通道下（GET/POST，
    `requestBody: "buffered"`），由桌面壳或 Web 载体在进入 handler 前统一检查来源、凭据和 Peer。
    桌面版页面从 `dsh-app://` 提供，普通相对路径到不了 Host；`/api` 下的精确 Fetch 路由由桌面壳
    直接分发，所以按钮不会再收到之前那种不带 JSON 的 `HTTP 400`。
  - 为什么分两步：总结要 1~5 秒，一次 POST 等到结果的话，响应会在回程被中间层切断
    （客户端报 `Response incomplete: length`）。分成"立刻返回 + 轮询"就没有这个窗口了。
  - 总结内容：读该会话的人类消息（规则与 `dsh-session-title` 一致），在字节预算内选取子集：
    **首条（交代意图）+ 最近若干条 + 中段等距采样最多 3 条**（只留首尾会让长会话的主题演化全丢），
    另外带上**当前标题**（作为稳定性锚点）、**最后一条助手回复**和**会话里用过的工具名**
    ——后两者让标题反映"最后做成了什么"，而不只是"问了什么"。
    然后调用官方共享策略：启动时用 `bindSessionTitleModel()` 取得官方「会话标题」模型槽，
    每次命名把 `slot` 连同 prompt / framing 传给 `executeSessionTitleLlm()`（模型与推理档位由槽决定）；
    最后用 `ctx.sessionTitle.rename()` 落标题。
  - **稳定性**：有当前标题时，提示词会要求"仍准确就原样返回"，只有主题实质变化才换名。
    所以反复点不会因为最近一句"继续"就把标题改掉；当前标题来自 fallback（截断的首条提问）时
    不作为锚点。
  - 输入预算按 **UTF-8 字节**算（官方 `maxInputBytes` 用 `Buffer.byteLength` 校验）。**不能用
    `String.length`**——那数的是 UTF-16 码元，一个汉字 3 字节却只算 1，中文密集的会话会被
    放行到 3 倍上限，然后在官方策略里抛 `input is N bytes, exceeding maxInputBytes`。
    单条消息自己就超预算时按字节截断（保留开头），不整段失败。
  - 标题长度：模型目标 **8 词 / 12 个汉字**，另有一道硬上限 **36 显示宽度**（≈18 个汉字或
    36 个 ASCII 字符，可用 `maxTitleWidth` 覆盖），超出按宽度截断。按钮上的状态文案另有
    `max-width:15em` + 省略号，免得错误信息把顶栏撑变形。
- 模型路由（DSH 0.4 起）：由 profile 的 `auxiliary-model-session-title` 行决定，本插件不再自己选模型。
  默认 `model: auxiliary` 用共享辅助模型；设为 `primary` 时把 `session.requestHeader().config`
  （该会话当前使用的 provider/model）交给官方槽作为主模型候选；也可以固定为某对 `provider` + `model`。
  推理档位同样由官方槽按任务策略选择（标题任务默认取模型支持的最低档）。

## 配置（可选）

标题长度与预算仍可在 profile 的 `cordis.patch.yml` 里给插件条目加 `config`：

```yaml
- id: dsh-session-namer
  config:
    targetWords: 8            # 非 CJK 目标词数（默认 8）
    targetCjkCharacters: 12   # CJK 目标字数（默认 12）
    maxTitleWidth: 36         # 标题显示宽度硬上限（默认 36）
    maxInputBytes: 60000      # 送进模型的输入上限
    maxOutputTokens: 1024     # 输出上限（含推理 token；别调得太小，见下）
    timeoutMs: 30000
```

> DSH 0.4 起，`provider` / `model` / `fallbackProvider` / `fallbackModel` 不再是本插件的配置项
> （0.4 的 `resolveSessionTitleLlmConfig()` 会直接拒绝 provider/model）。如果旧配置里还留着它们，
> 插件激活时会给出明确的迁移报错。标题用哪个模型改由官方的 `auxiliary-model-session-title` 行决定：

```yaml
- id: auxiliary-model-session-title
  config:
    model: primary   # 跟随会话当前模型；默认 auxiliary 用共享辅助模型
    # model: { provider: dy, model: deepseek-v4-flash }   # 或固定一个路由
    # reasoningEffort: low                               # 可选：不写则由标题任务取最低档
```

> 该行的 `config` 会整行替换默认值。不写 `model` 时标题任务默认用共享辅助模型
> （`auxiliary-model` 行）；`model: primary` 才是以前“用该会话当前模型”的行为。

> `maxOutputTokens` 不是标题长度。推理型路由（如 `deepseek-v4.1-flash`）即使把推理档
> 设成 `off`，也会先吐 100~160 个 thinking token；预算给 160 时经常被思考全吃光，
> 返回 `finish=length` 且正文为空，标题就拿不到。标题实际只花 ~150 token，预算给大
> 只是上限，不增加成本。

## 安装 / 卸载

从 npm 安装：

```bash
dsh plugin --profile web add dsh-session-renamer
```

或用仓库自带脚本本地安装：

```powershell
pwsh -NoProfile -File install-session-renamer.ps1      # 构建 + 复制进 profile + 注册 bundle
pwsh -NoProfile -File install-session-renamer.ps1 -Check
pwsh -NoProfile -File install-session-renamer.ps1 -Remove
```

profile 会自动解析：`-Profile` 显式指定 > 已经装了本插件的 profile > 唯一的 profile；
都确定不了就报错并列出候选，不再默认写死 `web`。本机只有一个 `desktop` profile：

```powershell
pwsh -NoProfile -File install-session-renamer.ps1 -Profile desktop
```

安装后需要**重启 `dsh web`**（或重开 DSH 应用）才会加载。

## 自检

零依赖、不需要 profile、不需要运行中的宿主：

```powershell
node selftest-session-namer.mjs               # 纯逻辑 + 路由 + 围栏 + 浏览器 half
node selftest-session-namer.mjs --installed   # 额外把构建产物与 profile 安装副本逐字节比对
```

`lib/index.js` 顶层 import 的 `@deepseek-ai/dsh-session-title-llm` 由宿主的 Loader 在运行时
解析，普通 node 进程解析不到，所以自检用 `selftest/stub-framework.mjs` 挂了一个解析桩——
桩只在自检里生效，不进入运行时。桩**镜像 DSH 0.4.0-rc.1 的真实契约**（严格的
`resolveSessionTitleLlmConfig`：拒绝 provider/model；`executeSessionTitleLlm`：要求
`prepared.slot`，且不再接受 `selectReasoningEffort`），路由测试桩只提供
`connection.fetch.register`、不提供 `webServer` 和已移除的 `requestRejection`；
所以退回旧写法会在自检里立刻失败。官方配置校验（`resolveSessionTitleLlmConfig`）在解析不到
官方包时会 SKIP 而不是失败；用 DSH 自带的 Electron 运行时跑自检时能解析到真实包，会真正执行校验。

## 已知边界

- **小输出预算会吃掉标题**：见配置一节的说明。模型把 `maxOutputTokens` 全花在
  thinking 上时，官方策略会以 `max-tokens` 结束、正文为空，命名失败并显示原因。
- **DSH 版本契约**：本版面向 **DSH 0.4+**（`package.json` 的 `engines.dsh` 为 `^0.4.0-rc.1`，
  在运行中的 **DSH 0.4.0-rc.1** 上验证）。DSH 0.4 把标题模型移入辅助模型设置：
  `resolveSessionTitleLlmConfig()` 只接受 `maxInputBytes` / `maxOutputTokens` / `timeoutMs`；
  `executeSessionTitleLlm()` 要求 `prepared.slot`（由 `bindSessionTitleModel()` 取得），
  `prepared.slot.resolve(会话路由, signal)` 决定实际模型与推理档位；旧的
  `generateSessionTitleWithLlm()` 与 `selectReasoningEffort` 已不再使用。路由部分要求
  `ctx.connection.fetch.register()`；旧 DSH 没有这个方法时会在加载时给出明确错误。
  桌面端和 Web 端的 `/api` 路由由宿主统一转发并先做准入检查，插件不在 handler 内重复鉴权。
  如果宿主半在 ESM link 阶段失败（例如新版本删了一个导出），Loader 不会创建 fiber，
  client half 也就不会进 boot graph —— 表现是插件页组件显示「未运行」、顶栏按钮消失。
- **助手侧信息是有界的**：标题输入里只带**最后一条**助手回复（最多 1.5KB）和最多 8 个工具名，
  更早的助手内容不参与；中段采样最多 3 条、每条最多 2KB。这是为了在 60KB 预算内同时保留
  "开场意图、演进过程、最后结果"，不是完整摘要。
- **纯图片提问的会话拿不到标题**：人类消息的判定要求 `source.kind === "user"` 且**文本块非空**
  （与官方 `dsh-session-title` 同规则），所以只贴了图、没打字的消息不算数，按钮返回
  `409 { code: "no-human-message", error: "无文字可总结" }`，客户端映射成短中文。
  不打算为这种会话硬凑标题：送进模型的只有文本，图片不会作为图片块进请求，凑出来只会是
  "用户上传了一张图片"这种零信息量结果。
- 只处理**进程内活着**的会话：`ctx.sessions.get(id)` 拿不到就返回 404（历史会话先打开一次即可）。
- 点了按钮会往会话日志追加官方同款事件（`session/title-llm-request` + `session/title`），
  不会打开新的对话轮次，也不进模型上下文。
- 目录是**真实复制**进 profile 的 `node_modules`，不是软链：这样安装副本才能被
  `selftest --installed` 逐字节比对，也避免 pnpm 的 link 语义在 profile 重装时改变解析路径。
  以后在该 profile 跑 `pnpm install` 可能清掉它，重跑安装脚本即可。
  （`@deepseek-ai/*` 由宿主 Loader 解析，与是否软链无关。）

## 文档

- 需求：[需求.md](需求.md)
- 项目规矩：[AGENTS.md](AGENTS.md)
