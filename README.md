# AGY Context

适用于 Google Antigravity 的上下文与模型透视插件，提供对话页底部状态栏、额度反推与用完时间预测、同屏双栏独立统计、回复单轮用量、Swarm 真名编队与源码级原生融合的多标签透视面板。

## 界面预览

### 对话页底栏、额度预测与同屏双栏

![对话页底栏、额度预测与同屏双栏](docs/overlay-split-quota.png)

### 侧栏透视面板

| 上下文总览与浏览器 | 调用全表与多 Agent 路由 |
| --- | --- |
| ![上下文总览](docs/panel-context.png) | ![调用全表](docs/panel-invocations.png) |

![上下文洞察](docs/panel-insights.png)

## 功能

- **底部状态栏与回复统计**：在输入框下方显示轮/步数、TPS、Token 用量、缓存命中率、估算费用、上下文进度和额度胶囊，并在每条回复下方显示单轮用量。
- **同屏双栏独立统计**：同时打开 `Side Question` 或子 Agent 右栏时，左右两栏上下文与回复用量严格隔离；右栏精简为 3 个胶囊，下属花费自动汇总进主会话总账与编队视图。
- **额度反推与用完时间预测**：结合本地调用记录反推 5h / 周额度总额，按本周期均速预测用完时间与是否早于重置，支持双列无框、双列微框、单行精简 3 种浮层排版切换。
- **多标签透视面板**：包含 `上下文`、`编队`、`上下文洞察`、`调用全表` 和 `插件设置`：
  - **上下文压缩线**：进度条对齐 Antigravity 真实压缩上限，支持超窗溢出提示。
  - **调用全表与路由**：展示模型、思考强度、缓存命中率、TTFT、纯 Decode / 端到端 TPS、系统提示词与工具 Schema，支持按 `主` / `SW` / `SQ` 筛选。
  - **上下文洞察与更新检查**：提供 7 日趋势、8 周活跃热力图与 GitHub Releases 新版本检测。
- **DLL 自动注入**：通过内置 `DWrite.dll` 完成界面注入，支持自动安装与更新后自动补装，不修改 `app.asar`。

## 安装与卸载

需要 Windows x64、PowerShell 7 与 Node.js。

### 方式一：下载 Release 压缩包

1. 前往 [GitHub Releases](https://github.com/SaigyoujiYusora/agy-context/releases/latest) 下载 `agy-context-v*-windows-x64.zip`。
2. 解压后在目录中打开 PowerShell 7 执行安装，完成后重启一次 Antigravity 即可生效：

```powershell
# 安装
pwsh ./install.ps1

# 卸载
pwsh ./install.ps1 -Uninstall
```

### 方式二：从源码安装

```powershell
git clone https://github.com/SaigyoujiYusora/agy-context.git
cd agy-context
pwsh ./install.ps1
```

> 非默认安装路径可通过 `-AntigravityDir "<路径>"` 指定。

## 编译 `DWrite.dll`

Release 中的 `DWrite.dll` 由 [`.github/workflows/release.yml`](.github/workflows/release.yml) 从源码自动编译打包。

如需本地自行编译，安装 Visual Studio / Build Tools 的 C++ x64 工具链后执行：

```powershell
pwsh ./native/build-dll.ps1
```

编译产物会输出到 `native/DWrite.dll`。

## 致谢与声明

界面中使用的 **Google Gemini** 与 **Google Antigravity** 官方品牌图标不在本仓库开源协议授权范围内，版权归 Google 所有。

本项目在前端源码层融合/参考了以下开源项目（已移除 Cordis / DeepSeek Harness 运行时依赖，改为原生支持 Antigravity）：

- **[dsh-context](https://github.com/bowenliang123/dsh-context)** — Apache License 2.0，见 [LICENSE.dsh-context](sidecars/panel/vendor/LICENSE.dsh-context)。
- **DeepSeek Harness UI 图标与进度环** — MIT License，见 [LICENSE.dsh-icons](sidecars/panel/vendor/LICENSE.dsh-icons)。
- **React & ReactDOM** — MIT License。
