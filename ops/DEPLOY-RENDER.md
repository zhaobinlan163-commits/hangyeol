# HanGyeol 上线验收

现有仓库通过 GitHub 的 main 分支连接 Render。推送可能立即触发构建。先完成[旧数据备份和数据库迁移准备](PROGRESS.md)，再安排上线。修改 Render 环境变量也可能重启旧服务。

## 上线前

1. 每台实际使用的设备分别导出学习进度。在旧云端仍可访问时单独保存旧存档。核对词卡、笔记、打卡和答题记录，在独立浏览器恢复副本。
2. 在目标 Supabase 项目执行最新版 [progress.sql](progress.sql)。用测试存档确认版本冲突、历史缺失保护和上一版快照。服务端使用 SUPABASE_URL 和 SUPABASE_SECRET_KEY。个人 AI Key 在浏览器设置，服务端兜底可选。
3. 核对现有 Render 服务的 GitHub 仓库、main 分支、自动部署和下表各项。手动创建的服务需在控制台逐项核对。不要另建同名服务。
4. 检查待提交清单包含 package-lock.json、新增源码和测试。排除 .env、data/progress、学习备份、build、dist 和 server.mjs。

| 项目 | 仓库配置 |
|---|---|
| Node | 22 |
| 构建 | `npm ci --include=dev && npm run lint && npm test && npm run build` |
| 启动 | `NODE_ENV=production node server.mjs` |
| 健康检查 | `/api/health` |
| 端口 | Render 注入 PORT，默认监听 0.0.0.0 |

在已安装依赖的 Windows 工作区可运行以下只做本地检查的命令。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\check-local.ps1
git status --short
git diff --check
```

## 获准发布后

先核对 Render 实际部署的提交和构建日志，再检查首页、健康接口、词库总数、手机 PWA 更新和导出。健康接口仅说明 Web 服务启动。用独立测试码验证跨设备恢复、冲突及服务重启后的持久化，再按迁移说明接入个人进度。如验收失败，保留原始备份，暂停写入，核对上一版服务与数据库的兼容性后再回滚。
