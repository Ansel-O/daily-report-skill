---
name: daily-report
description: >-
  Local daily/weekly report skill: OS-scheduled primary-monitor capture, privacy
  windows, end-of-day Markdown, and weekly rollup from that week's daily MDs.
  Use for 开工/收工/写日报/写周报/隐私模式, 開工/收工/寫日報/寫週報/隱私模式,
  start workday/end workday/write daily report/write weekly report/privacy mode,
  daily-report, or pasting a team weekly template.
---

# Daily Report（本地采集 → 收工成文 → 可滚周报）

## 边界（先读）

- **只做本地 skill**：无账号、无云端服务、无用户管理。
- **默认 Full**：窗口标题明文 + 主屏截图 + 应用类别。这才是完整意图。
- **收工时素材可能进入当前对话模型（往往上云）**。本地落盘 ≠ 不上云。
- 敏感时段请开启 **隐私模式**（只停截屏；前台活动日志仍继续，Full 模式可能包含窗口标题；可按时段或直到恢复）。
- 推荐 **全局安装**；数据默认跟本 skill 目录下的 `data/`。

## 能力取舍

| 做 | 不做（v0） |
|----|------------|
| 主屏定时截图 + **异步前台切换 log** | 副屏截图、录音、持续录屏 |
| OS 计划任务常驻采集（**Windows 隐藏窗口，避免抢焦点**） | 依赖 Cursor Automation 当采集引擎 |
| 收工批处理 + 草稿短问 | 白天实时视觉 API |
| 本地 Markdown 日报 + **本周日报拼接滚周报** | 钉钉/飞书默认直提、托管后端 |
| 用户粘贴部门周报 → `template-week.md` | 替每个岗位发明周报结构 |

## 脚本（在 skill 目录下执行）

```bash
node --version                      # 首次调用脚本前检查宿主依赖
node scripts/start-day.mjs          # 今日开工：调度截屏 + 启动前台 watcher
node scripts/start-day.mjs --locale zh-TW  # 首次使用时静默保存语言（zh-CN / zh-TW / en）
node scripts/capture.mjs            # 单次截屏采样（调度器也会调；隐藏窗口）
node scripts/watch-foreground.mjs   # 异步前台跟踪（通常由 start-day 拉起）
node scripts/privacy.mjs on 60      # 隐私 N 分钟（只停画面）
node scripts/privacy.mjs on         # 隐私直到 privacy off
node scripts/privacy.mjs off
node scripts/end-day.mjs            # 停调度 + 停 watcher + 生成 sessions 摘要 + 挑图建议
node scripts/summarize-day.mjs      # 不收工，仅压缩当日 log → sessions.md
node scripts/week-prep.mjs          # 拼接本周已定稿日报 → week-bundles/
node scripts/week-prep.mjs --date 2026-07-21  # 指定落在某周的一天
node scripts/status.mjs             # 状态
node scripts/locale.mjs en          # 以后切换交互/默认模板语言；不覆盖已有模板
node scripts/install-scheduler.mjs  # 仅安装 OS 调度
node scripts/uninstall-scheduler.mjs
```

**两层采集**：

- **截屏基线**：默认每 `intervalMinutes`（**10**）一次；Windows 隐藏启动。
- **事件截图**：确认「任务上下文」切换（进程/类别变了，且 dwell 通过）后补一张，**60s 冷却**；浏览器同进程只改标题不触发。
- **前台跟踪**：约 3 秒轮询；**停留 `dwellSeconds`（默认 10s）** 才写入 `focus`，减少标题抖动噪声。

watcher 的健康时间戳只写入本地 `data/watcher-health.json`；不会通知、联网或调用 Agent。`status` / `end-day` 仅在用户主动调用时读取它。

**收工流水线（推荐）**：`activity.jsonl` 压缩成 `sessions.md` → 按 session 挑图 → 再写日报。

Windows / macOS 均有实现；需本机已安装 Node.js。**实测：Windows 已联调；macOS 尚未真机验证**（Mac 首次使用需授予屏幕录制、辅助功能权限；进程名分类可能需按本机微调）。

## Agent 工作流

### 运行依赖预检（先于任何脚本）

1. 当前安装首次调用任何 `node scripts/...` 前，先运行 `node --version`。
2. 命令成功即可继续；不要为了本 skill 主动升级或重装已有 Node.js。
3. 若找不到 `node`，立即停止。此时不得创建/修改 `data/`、不得安装调度、不得把当天标记为已开工。
4. 用用户当前语言说明本 skill 需要 Node.js，并询问是否需要协助安装；**未获明确同意不得安装系统依赖**。
5. 用户同意后，优先引导安装 Node.js 当前 LTS。可在确认后使用本机已有包管理器（如 Windows `winget`、macOS Homebrew），否则提供 Node.js 官方安装入口；不要静默选择来源、提权或接受许可证。
6. 安装完成后重新运行 `node --version`。只有复查成功，才继续用户原本的开工、收工、隐私或周报操作。

此预检必须由 Agent/宿主 shell 完成，不能改写成 Node 脚本：缺少 Node.js 时，Node 脚本本身无法启动。

### 语言（Agent 自动处理，不让用户选模式）

- 支持 `zh-CN`、`zh-TW`、`en`。首次使用时根据用户当前消息静默判断，并把 `--locale` 传给 `start-day.mjs`；只有确实无法判断时才短问，不展示语言菜单。
- 优先级：用户本轮明确要求 > 已有用户模板/报告语言 > 已保存 `locale` > 当前消息语言 > `zh-CN`。
- 对话与提示跟随用户当前语言；日报/周报优先服从 `data/template.md` / `data/template-week.md` 的语言。
- 现有模板永不自动翻译或覆盖。用户要求切换语言时运行 `node scripts/locale.mjs <locale>`；新语言只影响脚本提示和以后首次创建的模板。
- JSON 字段、配置键、分类 ID、文件名和命令保持稳定英文，不随语言变化。
- 用户用 `/daily report`（部分 Cursor 版本显示为 `/daily-report`）显式选择本 skill 时，直接根据标签后的文字判断语言和动作；以 Cursor 实际插入的 skill 标签为准。

### 今日开工

1. 确认本安装的运行依赖预检已通过。
2. 首次使用时说明 Full 模式风险；以后直接开工。需要更保守时可改 `data/config.json`。
3. 运行 `node scripts/start-day.mjs`（工作目录 = 本 skill 根目录）。
4. 汇报数据目录、间隔、调度是否安装成功。

### 隐私模式

- 用户说「接下来 N 分钟隐私」→ `node scripts/privacy.mjs on N`
- 「开启隐私直到我恢复」→ `node scripts/privacy.mjs on`
- 「恢复采集」→ `node scripts/privacy.mjs off`

### 收工 / 写日报

1. 运行 `node scripts/end-day.mjs`（或先 `summarize-day.mjs` 预览）。
2. **先读** `sessions.md`（压缩时间线；含短中断折叠、`ambient`、`media?`），**禁止**把整份 `activity.jsonl` 当主输入。
3. **再按** `analyzeCandidates` 抽样看图（优先非 ambient 长 session；约 8～12 张）。
4. 按模板写草稿 → **短问** → 定稿 `data/reports/YYYY-MM-DD.md`。
5. 某时段信息不足：只补看该时段截图，不扩大到全天。

#### 成文信息源（使用建议）

推荐用户路径：**今日开工 → 白天照常 session 干活/聊天 → 收工**。收工时当前对话里往往已有任务意图与结果，这是体验加分，不是偷懒。

| 模式 | 何时用 | Agent 怎么做 |
|------|--------|--------------|
| **默认：综合** | 无特别声明 | 以 `sessions.md` + 抽样截图为时间/场景骨架；用**当前对话上下文**把可写的「完成」收成结果句；短问补缺、纠偏。三者冲突时：**短问结论 > 用户当轮明示 > 对话上下文 > 截图/标题观察**。 |
| **只信文件** | 用户明确说「只根据 sessions/截图」「不要用聊天上下文」等 | 不把对话里的实现细节写成「完成」；草稿只写文件能支撑的弱表述，其余一律短问。 |
| **无别的上下文** | 新开对话直接收工、或当天几乎没聊过事 | 自动等同「只信文件」：弱草稿 + 短问，不编造结果。 |

- 采集解决「在干什么、大致时段」；对话解决「做成了什么」。二者默认**叠加**，不必收窄成只认磁盘。
- 即使用了上下文，仍禁止把未短问确认的影音/空窗写成摸鱼或请假；仍禁止编造编号、量化、系统名。

#### 消费纪律（防跑偏）

- **观察 ≠ 判决。** 禁止用前台时长自动写「摸鱼」「不认真」。
- 边写边查、边聊边干、等模型时瞄 IM = 知识工作常态，不是计件工时。
- 模糊长段草稿用**多假设**，短问定调；主文写**结果**，时间结构放附录。
- `ambient`（网易云等）：默认一句带过/忽略。
- `media?`（YouTube/B 站等）：**必须短问**，不定性为摸鱼。
- 已折叠的短中断：主文不必逐条写成独立事项。

#### 默认短问（每次收工选 3～5 个，可合并）

1. 今天真正可写进「完成」的结果是什么？
2. 有没有阻塞？没有写「无」。
3. 明天优先 1～3 件？
4. 若有 `media?` 或长段浏览器/ChatGPT：是休息 / 午休 / 查资料 / 学习 / 等待生成 / 其它？
5. 若有明显空窗：是开会/离开座位，还是仍在电脑前？
6. 某时段是否需要补看更多截图？

### 存周报模板（推荐先做一次）

1. 用户粘贴部门正在用的周报（或范文）。
2. 整理为 Markdown，**保留对方栏目**，写入 `data/template-week.md`。
3. 不要用任何内置模板覆盖用户已有模板。

### 写周报

1. 运行 `node scripts/week-prep.mjs`（或带 `--date YYYY-MM-DD`）。
2. 阅读输出的 `bundlePath`（本周日报全文拼接；缺日会标注）。
3. 模板：首次写周报会按已保存语言从内置资产生成 `data/template-week.md` 并提醒一次；以后以该用户文件为准。
4. **归纳**成周报草稿（不是无脑粘贴重复）：合并同类项；量化可在周报写，但只能来自已有日报或用户补充，**禁止编造**。
5. 短问 1～3 个（缺哪几天？要否补量化？）后定稿到 `reportPath`（如 `data/reports/week-YYYY-MM-DD.md`，日期为该周一）。

### 扩展某时段

只增加该时段抽样送模，不重跑全天。

## 配置

首次 `start-day` 会把 `config.sample.json` 复制为 `data/config.json`。常用字段：

- `locale`：`zh-CN` / `zh-TW` / `en`；控制脚本提示和首次模板语言
- `intervalMinutes`：默认 **10**（截屏基线）
- `dwellSeconds`：默认 10
- `shortInterruptSeconds`：默认 **90**（短中断折回主 session）
- `eventScreenshot` / `eventScreenshotCooldownSeconds`：默认 true / 60
- `foregroundPollSeconds`：默认 3
- `sessionMaxMinutes`：默认 15
- `titleMode`：`full` 或 `category-only`
- `retentionDays`：默认 30（无自动删）
- 分类：`data/categories.json`（由 `categories.sample.json` 复制；含 `ambient`、`mediaHosts`）

### 如何改截屏频率

1. 编辑 **运行时配置**（不是 sample）：`data/config.json`
2. 改 `"intervalMinutes"`，例如 `15` → `10`
3. **重新挂调度**（改完不重启任务不会生效）：
   - 若今天已在采：再跑一次 `node scripts/start-day.mjs`，或只跑 `node scripts/install-scheduler.mjs`
4. 可用 `node scripts/status.mjs` 看当前配置里的间隔是否已是新值（`start-day` / `install-scheduler` 会按新配置重装 OS 任务）

说明位置：**给用户看的以本文 `SKILL.md` 为准**；开发改「出厂默认」改仓库 `docs/defaults.md` + `config.sample.json`。

## 显式调用示例

以下用 `/daily report` 表示 Cursor 插入的 daily-report skill 标签；若界面显示 `/daily-report`，保持界面给出的形式即可。

```text
# 简体中文
/daily report 开工
/daily report 接下来 30 分钟隐私模式
/daily report 收工并写今天日报
/daily report 写本周周报

# 繁體中文
/daily report 開工
/daily report 接下來 30 分鐘開啟隱私模式
/daily report 收工並寫今天日報
/daily report 寫本週週報

# English
/daily report Start my workday
/daily report Enable privacy mode for the next 30 minutes
/daily report End my workday and write today's daily report
/daily report Write my weekly report
```

显式选择 skill 最稳定；标签后的语言同时用于首次判断 `locale`，不需要再让用户选择语言。

## 自然语言触发示例

- 「今日开工」「开始记今天」
- 「接下来 30 分钟隐私模式」
- 「写今天日报」「收工」
- 「收工，只根据 sessions/截图写」（强制只信文件）
- 「这是我们周报格式：…请存成模板」
- 「写本周周报」
- 「把下午 2～3 点那段再细看一下」
- 「今日開工」「寫今天日報」「寫本週週報」
- “Start my workday” “Write today's daily report” “Write my weekly report”
