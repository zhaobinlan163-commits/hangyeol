# AGENTS.md — 给 AI 编程助手的仓库约定

韩语学习 PWA（React 19 + Vite 8 + Express）。详细交接见 `PROJECT.md`，先读它再动手。

## 命令

```bash
npm install                # 必须装 devDependencies
npm run lint               # tsc --noEmit，提交前必须通过
npm run build              # vite build + esbuild 打包 server.mjs
NODE_ENV=production node server.mjs   # 生产模式跑法（不设 NODE_ENV 不会读 PORT/不托管 dist）
```

- 无 `npm test` 脚本；单测用 `node --test src/**/*.test.ts`
- 部署：push 到 `main` → Render 自动构建（`render.yaml`）
- **`esbuild` 必须是 `^0.28`**：`^0.25` 会与 vite 8 的 peer 冲突，构建直接 ERESOLVE 失败

## 不可破坏的规则

1. **手机优先，且改动只影响手机**：所有页面按 390px 设计；桌面效果用 `sm:`/`md:`/`lg:` 保持原样。
2. **文案极简**：标题 ≤6 字、按钮 ≤4 字、优先图标（✕ ✓ 🔊 ←）；不要加回已删除的长说明/鼓励语。
3. **AI 回答不渲染中文长文**：只显示 `koreanSentences` + `grammarNote` + `keyVocab`。
4. **每人自带 Key**：前端把 key 放 `x-deepseek-key` 头；服务端用 `runWithAiConfig()` 单请求覆盖，
   不得落盘或写日志；`.env` 的 key 仅兜底。
5. **初学队列** = `cards.filter(c => c.stage === 0 && !c.lastReviewedAt)`：
   没背完的词次日顺延，**不能**推进复习。
6. **抽词必须顺序**：调用 `/api/topik/daily-draw` 时带 `sequential: true` 与本地全部韩语词作为 `excludeWords`。
7. **localStorage 键名不要改**（`hangyeol_*`），老用户数据会丢；新增键请追加并写进 `progressSync.ts`。

## 改动落点速查

| 需求 | 文件 |
|---|---|
| 抽词/词表/四环节入口 | `src/components/VocabGardenView.tsx` |
| 背诵会话（判题、反馈条、进度） | `src/components/DailyVocabSession.tsx` |
| 记忆算法 | `src/utils/ebbinghaus.ts`、`src/utils/srs.ts` |
| 语法数据 | `src/data/topikGrammar*.ts` + `GrammarWorkshopView` |
| AI 调用/提示词 | `server.ts` 各 `/api/*` handler、`src/services/deepseekService.ts` |
| 云存档 | `server.ts` 的 `/api/progress/:code`、`src/utils/progressSync.ts` |
| 样式密度/全局字号 | `src/index.css` |

## 完成前自检

- [ ] `npm run lint` 通过
- [ ] `npm run build` 成功
- [ ] 390px 宽无横向滚动；手机改动没有影响桌面
- [ ] 没往仓库里塞 `.env`、`data/progress`、`server.mjs`、截图
