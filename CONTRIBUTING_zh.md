# 参与 WeScan 开发

[English](CONTRIBUTING.md)

## 从源码构建

```bash
npm install
npm run build     # Obsidian linter + 类型检查 + 生产打包（main.js）
npm run lint      # 单独运行 Obsidian 社区插件 linter（eslint-plugin-obsidianmd）
npm test          # 针对模拟设备的协议、客户端与导入测试
```

## 项目结构

- `src/protocol/` —— 帧编解码、FNV-1a、MD5/HMAC。
- `src/service/` —— 设备客户端（当前为 EverSCAN 协议，含 TCP、心跳、下载）、连接管理与空闲断开、发现、导入、单词解析、闪卡掌握状态、扫记会话、本地记录。
- `src/view/`、`src/modals/`、`src/settingsTab.ts` —— 数据管理视图、闪卡复习、扫记入口与设置界面。
- `src/i18n.ts` —— 中英文文案；界面语言跟随 Obsidian 的界面语言。
- `tests/` —— 协议测试向量、模拟设备服务、客户端与导入测试。
- `tools/` —— 发布元数据检查（`check-release.mjs`）、发布说明生成（`release-notes.mjs`）和 Gitee 镜像同步（`sync-gitee.mjs`），由 CI 与工作流调用；`sync-gitee.mjs` 支持 `DRY_RUN=true` 本地试跑。

## 增加新设备支持

WeScan 目前只实现了 EverSCAN 一种设备协议。其他厂家的扫译笔、扫描笔、点读笔属于后续计划，接入时应当作为独立驱动加入，自带协议模块、模拟设备与测试，不改变现有 EverSCAN 的行为。开始开发前请先开 Issue，说明设备型号、固件，以及你能提供哪些抓包或测试设备。

## 推送前检查

欢迎提交 Issue 和 Pull Request。推送或提交 PR 前请运行：

```bash
npm run check:release   # 版本号、versions.json 与更新说明
npm run lint            # eslint-plugin-obsidianmd
npm test
npm run build           # Obsidian linter + 类型检查 + 生产打包
```

`npm run build` 会先执行 `eslint-plugin-obsidianmd` 检查，再类型检查并打包，所以每次构建都会经过社区规则校验。CI 和发布流程会执行同样的检查。

## 自动构建与发布（GitHub Actions）

- **CI**（`.github/workflows/ci.yml`）在推送到 `main` 或提交 Pull Request 时运行：安装依赖、核对发布元数据（版本号、`versions.json`、更新说明）、类型检查、单元测试、生产构建，并确认生成的 `main.js` 能被正常解析。
- **Release**（`.github/workflows/release.yml`）在 `manifest.json` 或 `CHANGELOG.md` 推送到 `main` 时运行。如果 `manifest.json` 里的版本还没有对应的 tag，它会自动更新 `versions.json`、执行与 CI 相同的检查和构建、打上版本 tag、生成构建来源证明，并创建 GitHub Release，附带 `main.js`、`manifest.json` 和 `styles.css`；发布说明取自 `CHANGELOG.md` 中 `## <版本号>` 一节。
- **Gitee 镜像同步**（`.github/workflows/sync-gitee.yml` + `tools/sync-gitee.mjs`）在 Release 工作流结束后运行（也可以手动 `workflow_dispatch` 并指定 tag 来回填旧版本）：把 GitHub 上的分支、tag、Release 说明和三个附件（`main.js`、`manifest.json`、`styles.css`）同步到 `gitee.com/northern_bank/WeScan`。GitHub 始终是唯一数据源，脚本只写入 Gitee，从不删除 Gitee 上的分支或 tag（唯一例外是附件大小变化时先删除旧附件再上传，因为 Gitee API 没有"替换附件"）。该工作流与发布流程分开，Gitee 故障不会影响 GitHub Release。Gitee 仓库可以直接用 Gitee 的「从 GitHub 导入/同步」创建 —— 它会同步分支和 tag，但不会同步 Release 说明与附件；要让 Release 也出现在 Gitee，只需在 GitHub 仓库的 *Settings → Secrets and variables → Actions* 添加 `GITEE_TOKEN`（Gitee 私人令牌，需要 `projects` 权限）。

发布新版本只需要三步：

1. 在 `CHANGELOG.md` 顶部新增 `## <版本号>` 一节，写清这一版的变化（缺少这一节时 CI 和发布流程都会失败）。
2. 把 `package.json` 和 `manifest.json` 的 `version` 改成同一个版本号（改动了最低 Obsidian 版本时同时更新 `minAppVersion`）。
3. 推送到 `main`。`versions.json` 由发布流程自动更新，不需要手动填写。

本地可以先检查：`npm run check:release`（核对版本号、`versions.json` 与更新说明），`npm run release:notes`（生成 `.release-notes.md` 预览发布说明）。
