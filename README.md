# Daily Report · 自动化日报

![Daily Report cover](assets/daily-report-cover.png)

[![Release](https://img.shields.io/github/v/release/Ansel-O/daily-report-skill?display_name=tag)](https://github.com/Ansel-O/daily-report-skill/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Windows tested](https://img.shields.io/badge/Windows-tested-0078D4)](#兼容性)
[![macOS untested](https://img.shields.io/badge/macOS-code%20supported%2C%20untested-lightgrey)](#兼容性)

让一天的工作痕迹自己长成日报。

Daily Report 是一个本地优先、跨 Agent 使用的自动化日报 / 周报 Skill。上班时告诉 Agent“开工”，它会通过操作系统定时记录主屏快照与前台应用上下文；下班时说“收工”，当前 Agent 才会读取当天材料、询问少量补充问题，并生成可编辑的 Markdown 日报。

繁中：本機優先的自動化日報／週報 Skill。工作期間只在本機記錄；「收工」後才由目前的 Agent 整理成文。

English: A local-first daily and weekly report Skill. It records activity locally during the workday and asks the current Agent to write the report only when you end work.

## 为什么做它

这个 Skill 主要面向想用 AI 解决一个真实小问题、但不想先学习复杂工程体系的用户。

你可以直接安装使用，也可以把它当作一个可拆解的例子，按照自己的工作习惯重新做一遍。后者往往更有价值：每个人的表达偏好、日报结构和隐私边界不同；重做或修改的过程，也会帮助你理解 Skill、自动化、操作系统权限和计算机安全。

如果你决定直接安装，最值得做的第一项定制不是改代码，而是把自己正在使用的日报模板交给 Agent。报告质量通常取决于模板是否贴合你的团队，而不是采集得越多越好。

## 它如何工作

```text
“开工”
   ↓
操作系统调度：定时截取主屏 + 本地 watcher 记录前台上下文
   ↓                         （工作期间不调用模型、不上传数据）
data/YYYY-MM-DD/
   ↓
“收工” → Agent 阅读当天材料 → 追问少量遗漏 → 生成日报 → 用户确认
   ↓
已定稿日报可继续汇总为周报
```

主要特点：

- 本地运行：脚本中没有网络请求，不需要账号、云服务或用户管理。
- 白天安静：采集阶段不调用大模型；Agent 只在开工、收工、写周报等交互时参与。
- 报告可控：日报和周报都使用本地 Markdown 模板，创建后不会被语言切换自动覆盖。
- 三语支持：简体中文、繁体中文、英文触发词、脚本提示与出厂模板。
- 隐私时段：临时停止截屏，恢复后继续工作流。
- 跨平台实现：Windows 已实测；macOS 有兼容代码，但作者尚无真机完成验证。

## 安装

### 1. 下载

从 [最新 Release](https://github.com/Ansel-O/daily-report-skill/releases/latest) 下载 `daily-report.zip`，解压后确认文件夹名称为 `daily-report`。

如果你的 Agent 支持 Skill 安装器，也可以把下面这个链接直接交给它：

```text
请安装这个 Skill：
https://github.com/Ansel-O/daily-report-skill/releases/latest/download/daily-report.zip
```

### 2. 放入 Skill 目录

常见位置如下；具体以你的客户端设置为准。

```text
Cursor（项目级）  <project>/.cursor/skills/daily-report
Cursor（用户级）  ~/.cursor/skills/daily-report
Codex（用户级）   ~/.codex/skills/daily-report
```

Windows 中 `~` 表示 `%USERPROFILE%`。

### 3. 首次开工

在调用任何脚本前，Agent 应先执行：

```bash
node --version
```

本机需要 Node.js。若未安装，Skill 会要求 Agent 停止启动，并在得到你的明确同意后才协助安装当前 Node.js LTS；它不会静默安装系统依赖。

随后对 Agent 说：

```text
/daily report 开工
/daily report 開工
/daily report Start my workday
```

界面也可能显示 `/daily-report`，以客户端实际插入的 Skill 标签为准。自然语言“今日开工”“收工”“写日报”“写周报”及对应的繁中、英文表达也可以触发。

## 常用操作

| 目的 | 简中 | 繁中 | English |
| --- | --- | --- | --- |
| 开始 | 开工 / 今日开工 | 開工 / 今日開工 | Start my workday |
| 结束并写日报 | 收工 / 写日报 | 收工 / 寫日報 | End my workday / Write my daily report |
| 写周报 | 写周报 | 寫週報 | Write my weekly report |
| 开启隐私时段 | 隐私模式 30 分钟 | 隱私模式 30 分鐘 | Privacy mode for 30 minutes |
| 查看状态 | 查看日报采集状态 | 查看日報採集狀態 | Check daily report status |

也可以在 Skill 根目录直接运行：

```bash
node scripts/start-day.mjs
node scripts/privacy.mjs on 30
node scripts/privacy.mjs off
node scripts/status.mjs
node scripts/end-day.mjs
node scripts/week-prep.mjs
```

## 模板与语言

首次运行会根据对话语言，从 `assets/templates/<locale>/` 创建用户模板：

```text
data/template.md       日报模板
data/template-week.md  周报模板
```

把你现有的日报或周报模板贴给 Agent，并要求它更新对应模板即可。模板一旦创建，只由用户维护；切换语言不会翻译或覆盖已有模板。

支持的出厂语言：

- `zh-CN`：简体中文
- `zh-TW`：繁体中文
- `en`：英文

切换后续脚本提示和新建模板的默认语言：

```bash
node scripts/locale.mjs zh-CN
node scripts/locale.mjs zh-TW
node scripts/locale.mjs en
```

其他语言可以通过增加 locale 文案和模板自行扩展。

## 隐私与风险

这个 Skill 不能只在受限沙盒里完成工作，因为它需要：

- 截取主屏画面；
- 查询当前前台应用和窗口标题；
- 创建操作系统级定时任务；
- 在本机持续运行轻量 watcher；
- 让 Agent 在收工时读取当天的本地材料。

因此，公司平台版本标记为“中风险”。这不是因为它会上传数据——当前脚本没有网络请求——而是因为屏幕与窗口标题本身可能包含敏感信息，并且系统调度需要主机权限。

默认 Full 模式会保存截图与窗口标题。开启隐私模式后停止截屏，但前台活动日志仍会继续，用于保留工作时段连续性。涉及客户数据、财务、人事、法务、医疗、凭证或其他高敏感信息的岗位，应先评估是否适合使用；必要时不要安装，或在进入敏感工作前开启隐私模式。

运行数据只写入 Skill 本地的 `data/`，并已被 Git 忽略：

```text
data/YYYY-MM-DD/   当天截图、活动与会话材料
data/reports/      已生成的日报
data/week-bundles/ 周报素材
```

不要把 `data/` 上传到 GitHub、网盘或团队公共目录。卸载前如需保留日报，请只备份你确认过的 Markdown 报告。

## 性能与兼容性

### Windows

作者已连续实际使用并完成端到端验证。前台 watcher 约每 3 秒检查一次活动窗口，并复用隐藏的本地查询进程，同时进行防抖和去重；截图默认每 10 分钟一次，可在 `data/config.json` 修改。

作者环境观察到的常驻内存通常是几十到约百 MB 的量级（包含 Node.js、PowerShell 和系统差异），这不是固定承诺；请以自己电脑的任务管理器为准。

### macOS

包含 `launchd` 调度、截图和前台应用兼容实现，但作者没有 Mac 真机，因此尚未完成现场验证。首次使用需要自行授予“屏幕录制”和“辅助功能”等系统权限。如果你完成了验证，欢迎提交 Issue 或 Pull Request。

## 配置文件

| 文件 | 用途 |
| --- | --- |
| `config.sample.json` | 出厂配置，首次使用复制为 `data/config.json` |
| `categories.sample.json` | 分类、ambient 与媒体站点规则 |
| `assets/templates/<locale>/daily.md` | 三语日报模板 |
| `assets/templates/<locale>/weekly.md` | 三语周报模板 |
| `SKILL.md` | Agent 工作流、触发方式和安全边界 |

修改 `data/config.json` 的 `intervalMinutes` 后，重新执行 `start-day` 或安装调度即可应用新的截屏间隔。

## 贡献

欢迎提交 Issue、Pull Request 或分享你的模板。尤其欢迎：

- macOS 真机验证与兼容修复；
- 新语言模板；
- 不暴露真实工作数据的测试样例；
- 更清晰的隐私边界和卸载体验。

提交问题时请勿上传真实截图、窗口标题、日报内容或 `data/` 目录。

## License

[MIT](LICENSE) © 2026 Ansel-O

