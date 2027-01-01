# dsh-session-renamer 项目规矩

全局规矩（需求复述、根因修复、尊重现有项目、用户体验、汇报格式、验收 skill、EgoLite 浏览器）以系统提示词为准，本文件只补本项目专属条目。

## 本项目专属

- 需求以同目录《需求.md》为准；需求变更先改需求.md 再改代码。
- 交活前调用 acceptance-check skill，验收三要素缺一不可。
- 页面测试验收截图用本机 EgoLite 真实浏览器，禁止无头浏览器。
- 一个任务一个会话；新任务新开会话导入本文件夹。
- 密钥、密码不进仓库、不进聊天；.env 只存本机。
- 对外名字统一为 `dsh-session-renamer`；npm 包名保持 `dsh-session-renamer`，旧名 `dsh-session-namer` 只允许出现在迁移说明和历史提交里。
- 目录按当前项目结构 + project-kickoff 规则，不照搬其它插件；零运行时依赖、无转译器。
- `src/` 是源码，`lib/` 是构建产物：改完 `src/` 必须跑 `node build.mjs`，把 `lib/` 一起提交；只改 `lib/` 不算改。
- 自检：`node selftest-session-namer.mjs`；统一改名完成后按新文件名执行。
