# 한결 HanGyeol — 韩语伴学智能体 · 项目交接文档

> 本地第四阶段在词库首页整合初学、到期复习、每日语法、分钟和 XP。手机直接显示，桌面点「每日任务」展开。每天默认 2 条语法，跟随抽词等级，阅读与掌握分开。原计划键增加 grammarGoal、grammarDoneIds，原统计键增加 readGrammarIds。初学按当天确认的不同词卡计数，换批保留，打卡仍为 900 秒。词表数据在服务端加载时通过 src/services/wordbook.ts 补充搭配，原词表与顺序不变。测试用 npm test。
>
> 本地第二阶段已加入 Supabase 持久化、版本检查和旧存档迁移。旧部署与新版本的差异、备份顺序及配置详见 [迁移说明](ops/PROGRESS.md)。下文保留原站交接基线。

> 目的：把这套代码完整交代给下一位维护者 / AI 编程助手（如 Codex），
> 说清「它是什么、怎么跑、业务规则是什么、哪里还欠债」，避免改坏核心逻辑。
>
> 最后更新：2026-12-02 · 对应提交 `28940fe`

---

## 1. 这是什么

一个给中文母语者学韩语的 Web 应用（PWA），核心能力：

| 模块 | 作用 |
|---|---|
| 每日背词 | 从 4,056 条 TOPIK 官方词书按顺序抽词，四环节：初学 → 复习 → 巩固 → 闪卡 |
| AI 陪练 | 多轮对话 + 朗读，回答只展示「可跟读句子 + 语法要点 + 核心词」 |
| 语法造句 | 248 条语法点，可按等级筛选、造句 AI 批改、AI 答疑、一键存笔记 |
| 视频解析 | YouTube 链接 / 字幕文件导入，逐句拆解台词，生词入词库 |
| 笔记本 | 折叠式笔记，带标签筛选 |
| 打卡日历 | 每天练满 15 分钟自动打卡，连续天数由记录推导 |

用户规模假设：自己 + 朋友（几十人级），无账号体系。

---

## 2. 技术栈

- **前端**：React 19 + TypeScript + Vite 8（rolldown）+ Tailwind CSS 4
- **后端**：Express 4 + `ws`（`server.ts`），DeepSeek OpenAI 兼容接口代理
- **构建**：`vite build`（前端）+ `esbuild`（把 `server.ts` 打成 `server.mjs`）
- **运行时**：Node 22+（`.node-version`）；**不需要** Node 的 TS 运行时（已打包）
- **部署**：Render 免费档（`render.yaml`）；另有 `Dockerfile` 可跑容器
- **数据**：无数据库。学习数据全在浏览器 `localStorage`，可选云存档 = 服务器上的 JSON 文件

### 本地运行

```bash
npm install
node --env-file=.env server.ts   # 或 npm run dev（tsx）
# 打开 http://localhost:3000
```

生产模式（等同 Render）：

```bash
npm run build                     # dist/ + server.mjs
NODE_ENV=production PORT=3000 node server.mjs
```

> `NODE_ENV=production` 是硬要求：只有生产模式才会读 `process.env.PORT` 并托管 `dist/`。

---

## 3. 目录结构

```
server.ts                 Express 服务：静态托管 + /api/* + /api/live-tutor(WS)
src/
  App.tsx                 顶层：tab 路由、概览条、设置弹窗、云同步 hook
  components/
    TopBar.tsx            顶栏（手机：logo+短标签+齿轮；桌面：完整导航+复习按钮）
    DailyOverviewBar.tsx  一行概览：XP / 词 / 练习
    VocabGardenView.tsx   每日背词主页（抽词、四环节入口、词表、词详情）
    DailyVocabSession.tsx 背诵会话（初学/复习/巩固/闪卡 + 判题 + 反馈条）
    TopikWordbookBrowser.tsx 官方词书浏览器
    AiTutorChatView.tsx   AI 对话（角色选择一行、消息流）
    LiveTutorCallView.tsx AI 陪练外壳（仅 chat 模式；call 模式已废弃未删）
    GrammarWorkshopView.tsx 语法（列表三档折叠 + 详情 + 造句批改 + 问 AI）
    VideoAnalyzerView.tsx 视频解析（导入面板折叠、播放器、台词、精选片段）
    NotesView.tsx         笔记本（折叠列表 + 标签筛选）
    CheckinCalendar.tsx   打卡日历（可折叠）
    AiSettingsDialog.tsx  设置：API Key 本机存储 + 进度导出/导入/云存档
    KoreanReadButton.tsx  朗读按钮（常速/慢速）
    GrowthStageIcon.tsx   记忆阶段小图标（部分位置已移除）
  hooks/
    useLearningStore.ts   词库 + 统计 + 每日计划 + 打卡（localStorage 持久化）
    useNotesStore.ts      笔记 CRUD
    useAutoSync.ts        云存档自动同步（8s 防抖 + 首次合并）
    useKoreanAudio.ts     TTS 播放（/api/tts，带缓存）
  services/
    deepseekService.ts    服务端专用：DeepSeek 调用、JSON 解析、错误归一
    youtubeCaptions.ts    服务端：抓 YouTube 字幕轨
  utils/
    srs.ts / ebbinghaus.ts  记忆算法核心
    progressSync.ts       云存档 payload 收集/合并
    dailyOverview.ts      概览指标与鼓励语
    api.ts                前端 fetch 封装 + 请求头注入 AI Key
  data/
    topikVocab.ts, seedData.ts           种子词/语法
    topikGrammar*.ts                      248 条语法（分 7 个文件）
data/topik-official-book.json            4,056 条官方词书（含 collocationZh）
public/                                   PWA 图标、manifest、sw.js
ops/                                      域名/Render 部署与 Cloudflare 隧道文档
scripts/                                  图标生成、搭配批量翻译
```

---

## 4. 数据模型与本地存储

全部存 `localStorage`，键名带 `hangyeol_` 前缀：

| Key | 内容 |
|---|---|
| `hangyeol_vocab_v1` | `VocabCard[]`：词卡 + 记忆阶段 + 艾宾浩斯节点 |
| `hangyeol_stats_v2` | `DailyStats`：XP、今日词数、今日练习秒数、连续天数 |
| `hangyeol_daily_plan_v1` | `DailyVocabPlan`：今日抽词、三环节进度（按 `dateKey` 每日重置） |
| `hangyeol_chat_v1` | AI 陪练消息 |
| `hangyeol_checkin_v1` | `{ "YYYY-MM-DD": 秒数 }`，≥900 秒算打卡 |
| `hangyeol_notes_v1` | `StudyNote[]` |
| `hangyeol_ai_config_v1` | `{ apiKey, baseUrl, model }`（用户自己的 DeepSeek Key） |
| `hangyeol_progress_code_v1` | 云存档码（可空） |
| `hangyeol_autosync_v1` | 自动同步开关（默认开） |
| `hangyeol_last_sync_v1` | 上次同步时间 |

`VocabCard` 关键字段（见 `src/types/learning.ts`）：
`stage: 0..5`（0 = 从未学过）、`lastReviewedAt`、`ebbinghausStep: 0..8`、
`nextReviewAt`、`isForgotten`、`correctCount` / `wrongCount`、`topikLevel`。

---

## 5. 核心业务规则（改代码前必读）

### 5.1 每日抽词（严格顺序）

`POST /api/topik/daily-draw`，前端调用时固定带 `sequential: true`：

- 词池按「官方大纲优先 → 等级 → 词频」排序
- **从前往后顺序取**，`excludeWords` 传本地已有全部韩语词
- 因此不会重复、不会跳词；抽完提示「这个级别没有更多新词了」

### 5.2 四环节

| 环节 | 队列来源 | 说明 |
|---|---|---|
| 初学 `learn` | `cards.filter(c => c.stage === 0 && !c.lastReviewedAt)` | **未学完的词会顺延到第二天**，与新词累加，不进入复习 |
| 复习 `review` | `buildEbbinghausReviewQueue`（stage > 0 且到期 / 遗忘词优先） | 按 9 节点间隔推进 |
| 巩固 `check` | 今日词单 + 错词，**两轮**：先选词（选择题/拼字），再可选打字轮 | 打字轮可跳过 |
| 闪卡 `flashcard` | 今日词 / 错词 | 看韩想中 / 看中想韩 / 听音盲抽 |

艾宾浩斯 9 节点（`EBBINGHAUS_STEPS`）：5分 → 30分 → 12时 → 1天 → 2天 → 4天 → 7天 → 15天 → 30天。

### 5.3 判题与反馈

- 答对：`stage`/`ebbinghausStep` 前进，反馈条只显示一行「下次复习：X 后」+ 继续
- 答错：记为 `isForgotten`、重置节点、5 分钟后回炉
- 手机端反馈条、进度、节点圆点都在**卡片头部同一行**内

### 5.4 打卡

- 页面可见性为 visible 时每秒累加 `stats.todayPracticeSeconds` 与 `checkin[today]`
- `checkin[today] >= 900` 才计入打卡日；连续天数由记录回推
- 日历默认收起，标题行显示「连续 N 天 / 本月 M 天」

### 5.5 多用户 API Key

- 用户在设置里填自己的 Key → 存本机 → 每次请求带三个头：
  `x-deepseek-key` / `x-deepseek-base` / `x-deepseek-model`
- 服务端中间件用 `runWithAiConfig()`（`AsyncLocalStorage`）做**单请求覆盖**，
  不落盘、不写日志；`.env` 的 `DEEPSEEK_API_KEY` 仅作兜底
- `hasConfiguredDeepSeekKey()` 会同时看请求头和 env

### 5.6 云存档

- `POST /api/progress/:code`：整包覆盖（词库/统计/计划/聊天/打卡/笔记）
- 自动同步：数据指纹变化 → 8 秒防抖上传；打开页面时把云端数据**合并**进本地
  （打卡按「取较大值」合并，其他键只补缺失）
- 无鉴权：知道存档码即可读写；服务器磁盘是临时的（Render 重新部署即清空）

---

## 6. 服务端 API 一览（`server.ts`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 状态、模型、是否有 key、词书数量 |
| GET | `/api/topik/stats` | 词书统计 |
| GET | `/api/topik/words` | 词书分页/搜索（`level`/`q`/`page`） |
| POST | `/api/topik/daily-draw` | 抽词（`sequential` 顺序模式） |
| POST | `/api/tts` | 韩语语音合成（内存缓存 300 条） |
| POST | `/api/chat` | AI 陪练（JSON：replyZh / koreanSentences / keyVocab / grammarNote） |
| POST | `/api/grammar/evaluate` | 造句批改 |
| POST | `/api/grammar/ask` | 语法答疑 |
| POST | `/api/pronunciation/analyze` | 发音文本分析（语音模块已从 UI 移除，接口保留） |
| POST | `/api/expression/suggest` | 地道表达改写 |
| POST | `/api/video/oembed` · `/api/video/youtube-captions` · `/api/video/parse` | 视频解析链路 |
| POST | `/api/ai/verify` | 设置里的「测试」按钮 |
| GET/POST | `/api/progress/:code` | 云存档 |
| WS | `/api/live-tutor` | 实时语音陪练（UI 已移除入口，接口保留） |

未知 `/api/*` 统一返回 404 JSON；错误统一走 `sendApiError()`。

---

## 7. 前端约定（**动样式前必看**）

1. **手机优先**：所有页面按 390px 宽度设计，桌面用 `sm:` / `md:` / `lg:` 断点增强。
   最近的改动都要求「只影响手机」，桌面保持原样 —— 新增样式请遵循同一原则。
2. **手机端密度**：`src/index.css` 里有 `@media (width <= 639px)` 把 `space-y-*` / `gap-*` 减半，
   新增间距类会自动生效，不要再单独写小间距。
3. **文案极简**：标题 ≤ 6 字，按钮 ≤ 4 字，尽量用图标（✕ / ✓ / 🔊 / ←）。
   已经删掉的冗余说明不要加回来（环节长描述、页面副标题、成就式鼓励语）。
4. **配色**：初学=蓝、复习=琥珀、巩固=绿、闪卡=灰；主色 `blue-700`。
5. **字号**：`html { font-size: 15px }`，Tailwind 的 rem 尺寸整体缩小过。
6. **AI 回答不铺中文长文**：只渲染 `koreanSentences` + `grammarNote` + `keyVocab`。

---

## 8. 构建 / 测试 / 发布

```bash
npm run lint          # tsc --noEmit（CI 级别门槛，提交前必跑）
npm run build         # vite build + esbuild server.mjs
npm run build:server  # 只打后端
npm test              # 无标准脚本；单测文件用 node --test 跑 src/**/*.test.ts
```

发布：`git push origin main` → Render 自动部署（`render.yaml`，约 1 分钟）。

- 构建命令：`npm install --include=dev && npm run build`
- 启动命令：`NODE_ENV=production node server.mjs`
- 健康检查：`/api/health`
- 注意：`npm install` 必须带 `--include=dev`，否则 vite 装不上；
  `esbuild` 必须是 `^0.28`（vite 8 的 peer 要求，曾因 `^0.25` 导致 ERESOLVE 构建失败）

---

## 9. 已知技术债与优化机会（建议优先处理）

### 高价值

1. **死代码清理**
   - `LiveTutorCallView` 仍保留 call 模式的全部逻辑（录音、WS、PCM 处理），UI 入口已移除
   - `PronunciationCoachView.tsx` 已完全不被引用，可删除
   - `GrowthStageIcon` 部分位置已移除，确认后可删
2. **云存档**：目前整包覆盖 + 无鉴权 + 临时磁盘。建议改为 SQLite/Postgres + 简单口令哈希，
   或对接 Supabase/Cloudflare D1；同时做「按字段合并」避免两台设备互相覆盖。
3. **前端包体**：单 chunk ≈ 800 KB（gzip 225 KB）。语法 248 条与 4,056 词数据都在首包，
   建议 `React.lazy` 拆路由、词书 JSON 改为按需加载。
4. **测试覆盖**：只有 `src/utils/*.test.ts` 与 `deepseekService.test.ts`；
   会话状态机（初学队列、巩固两轮、评分推进）没有测试，重构前建议先补。
5. **时区与「今天」**：`getTodayDateKey()` 用本地时区，跨时区旅行/零点边界会有歧义；
   建议统一为「本地 04:00 切换」或显式时区。

### 一般

6. `server.ts` 单文件 1,000+ 行，建议按 `routes/` 拆分。
7. TTS 合成是服务端 CPU 操作，免费实例 0.1 核下并发差；可考虑浏览器 `speechSynthesis` 兜底。
8. `data/topik-official-book.json` 1.9 MB，启动时全量读入内存；
   可考虑 SQLite 或按等级拆分。
9. 语法列表一次性渲染 248 条（默认仅显示 6 条，但数据全在内存），
   可做虚拟列表。
10. `esbuild`/`vite` 版本较新，升级时注意 peer 冲突（见第 8 节）。

---

## 10. 常见修改指南

### 加语法条目

在 `src/data/topikGrammarPack6.ts` 追加对象（或新建 pack7 并在
`GrammarWorkshopView` 的 `ALL_GRAMMAR_LESSONS` 里展开）。字段见 `GrammarLesson`。

### 改每日词量/等级

- 默认值在 `useLearningStore.ts` 的 `createDefaultDailyPlan()`（count=15）
- UI 上下限在 `VocabGardenView` 的 slider（5–50）

### 改打卡门槛

`src/hooks/useLearningStore.ts` 的 `CHECKIN_TARGET_SECONDS`（当前 15×60）。

### 改抽词顺序

`server.ts` 的 `/api/topik/daily-draw`：`sequential` 分支即顺序模式，
排序规则在 `rankedPool`。

### 加新页面 / tab

1. `types/learning.ts` 的 `ActiveTab` 加值
2. `TopBar.tsx` 的 `NAV_ITEMS` 加 `{ id, label, short }`
3. `App.tsx` 增加 `{activeTab === 'xxx' && <View/>}` 与底部链接（如有）

---

## 11. 部署现状

| 项 | 值 |
|---|---|
| 生产地址 | https://hangyeol.onrender.com |
| 仓库 | https://github.com/zhaobinlan163-commits/hangyeol（`main` 自动部署） |
| 平台 | Render 免费档（singapore，闲置 15 分钟休眠，冷启动 ~50s） |
| 备用 | 本机 Cloudflare Quick Tunnel（见 `RUN.md` 第六节） |
| 域名 | 未购买；自定义域名方案见 `ops/DOMAIN.md` |

---

## 12. 交接验收清单

- [ ] `npm install && npm run lint && npm run build` 全绿
- [ ] `NODE_ENV=production node server.mjs` 起得来，`/api/health` 返回 `ok`
- [ ] 新浏览器打开：词库为空、统计为 0、无预置数据
- [ ] 抽 15 词 → 初学 → 复习 → 巩固（选词轮 + 可跳过打字轮）流程可走通
- [ ] 手机 390px 宽下无横向滚动，顶栏一行、概览一行、四环节一行
- [ ] 设置里填 Key → 「测试」通过；不填 Key 时 AI 功能提示去设置
