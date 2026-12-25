<p align="center">
  <img src="docs/logo-black/logo.svg" alt="CFlow" width="120">
</p>

<h1 align="center">CFlow</h1>

<p align="center">把 <strong>Command Code</strong> 的订阅额度，变成任意 harness 都能用的 OpenAI / Anthropic 兼容端点。</p>

[Command Code](https://commandcode.ai)（含 $1/月的 Go 套餐）订阅反向代理。CFlow 对外提供
`/v1/chat/completions`、`/v1/responses` 与 `/v1/messages`，Claude Code、OpenCode、ZCode、cURL
或任意 OpenAI · Anthropic SDK 都能直接接入；自带完整的中文 Web 管理台——仪表盘、请求日志、
用量统计、账号用量、模型价目、密钥管理、设备指纹、设置——以及开箱即用的 macOS / Windows 桌面版。

协议层派生自 [MAXeaglet/commandcode-proxy](https://github.com/MAXeaglet/commandcode-proxy)（MIT，基线
`9bdfafc`），wire 行为与其逐项对齐，并保持其测试套件全绿。详见 [NOTICE](./NOTICE)。

> **免责声明**：CFlow 是非官方逆向工程产物，与 Command Code / Langbase 无关联。使用逆向协议可能
> 违反 Command Code 服务条款，账号风险由使用者自行承担，仅供学习与研究用途。

![CFlow 总览仪表盘 · 明亮模式](docs/screenshots/dashboard.png)

## 目录

- [核心特性](#核心特性)
- [界面预览](#界面预览)
- [快速开始](#快速开始)
- [接入 harness](#接入-harness)
- [功能详解](#功能详解)
- [配置](#配置)
- [安全与部署](#安全与部署)
- [界面设计](#界面设计)
- [许可](#许可)

## 核心特性

- **三协议全兼容**：OpenAI Chat Completions、OpenAI Responses、Anthropic Messages，SSE 流式与非流式皆可。
- **完整的协议细节**：工具调用、多模态图片输入、`reasoning_effort`、缓存命中计量、thinking 签名伪装。
- **Responses 多模态与保活**：工具截图按 CC 的 image 块发出（不把 base64 当文本分词），用户图片和并行工具调用图片都保留；工具截图按 `CC_MAX_TOOL_IMAGE_MB` 预算裁剪。流式请求提前发 `response.created`/`in_progress` 并每 5s 发 SSE 心跳，零输出报 `response.failed` 而不是谎报成功。
- **确定性设备指纹**：每个 key 对应一台固定设备，对齐官方 CLI 1.96.2 的流量形态；「设备指纹」页可可视化查验。
- **不会白等**：零输出 / 连续超时响应自动转 429，让下游 SDK 自动重试（流式 `/v1/responses` 若已提前发出 `response.created`，则按协议报 `response.failed`）；上游闪断（尚未向客户端写字节前）自动重试；客户端断连时真实中止上游。
- **客户端密钥体系**：`sk-ccp-*` 密钥（哈希存储、显式绑定上游 key、可吊销），也支持 `user_*` 直通。
- **Web 管理台**：实时请求日志（SSE）、用量聚合、密钥管理、协议漂移告警、账号用量矩阵与模型价目。
- **额度自动轮转**：402 信用耗尽、429 窗口到顶、甚至 200 的 SSE 内错误都能识别并换号重试。
- **SQLite 持久化**：内置 `node:sqlite`，零原生依赖；请求日志默认留 30 天，用量按天 × key × 模型聚合。
- **零运行时依赖**：Node ≥ 22.5 即可跑；同时提供 esbuild 单文件 bundle 与桌面应用。
- **懂产品的桌面客户端**：macOS / Windows 安装包、系统托盘、启动页，以及可选的在线自动更新。
- **鉴枢设计系统**：全站使用 AuthNexus 设计系统，仅此一套主题，内置明亮 / 暗黑两种模式。

## 界面预览

界面采用「鉴枢（AuthNexus）」设计系统 v0.1.0 的**一套主题**，右上角按钮可切换明亮 / 暗黑模式（偏好存于
`localStorage`），桌面端与移动端一脉相承。以下均为当前版本的真实界面截图（1440×1080）。

| 总览 · 明亮模式 | 总览 · 暗黑模式 |
|:---:|:---:|
| <img src="docs/screenshots/dashboard.png" width="430" alt="总览 · 明亮模式"> | <img src="docs/screenshots/dashboard-dark.png" width="430" alt="总览 · 暗黑模式"> |

| 请求日志（实时 SSE，按端点 / 状态 / 密钥过滤，分页） | 用量统计（按天 / 模型 / 密钥） |
|:---:|:---:|
| <img src="docs/screenshots/logs.png" width="430" alt="请求日志"> | <img src="docs/screenshots/usage.png" width="430" alt="用量统计"> |

| 账号用量（模板条 / 信用余额 / 期账累计） | 模型列表（官方价目 × 本地用量的参考成本） |
|:---:|:---:|
| <img src="docs/screenshots/accounts.png" width="430" alt="账号用量"> | <img src="docs/screenshots/models.png" width="430" alt="模型列表"> |

| 密钥管理（上游账户 + 客户端密钥） | 设置（端口、协议开关、日志留存） |
|:---:|:---:|
| <img src="docs/screenshots/keys.png" width="430" alt="密钥管理"> | <img src="docs/screenshots/settings.png" width="430" alt="设置"> |

<img src="docs/screenshots/fingerprint.png" width="860" alt="设备指纹">

## 快速开始

### 方式〇：桌面版（macOS / Windows，推荐）

从 GitHub Releases（或 `release/` 目录 / Actions 产物）获取安装包：

| 平台 | 文件 | 说明 |
|---|---|---|
| macOS Apple Silicon | `CFlow-<v>-arm64.dmg` | M 系列芯片 |
| macOS Intel | `CFlow-<v>.dmg` | Intel 芯片 |
| Windows x64 | `CFlow-Setup-<v>-x64.exe` | 安装版（NSIS） |
| Windows x64 | `CFlow-Portable-<v>-x64.exe` | 免安装便携版 |
| Windows 通用 | `CFlow-Setup-<v>.exe` | 双架构合并安装器 |

- 管理界面免登录（仅监听回环地址，浏览器跨站写由 Origin 校验拦截）。
- 关闭窗口后服务在**后台继续运行**（托盘图标常驻，默认 `http://127.0.0.1:3050`）；从托盘菜单「退出」才真正结束。端口被占用时自动向后尝试。
- **窗口外观**：Windows 端使用自绘标题栏（设置 → 标题栏风格），可选 `Windows`（左侧图标 + CFlow，右上角最小化 / 最大化 / 关闭）或 `macOS`（左上角红黄绿交通灯、居中标题），切换后重启应用生效；macOS 端始终保留系统原生标题栏，不显示该选项。
- **在线更新**：启动后与每 6 小时自动检查 GitHub Releases（优先读取 Release 附带的 `latest.json` 静态清单，读不到再回退 GitHub API），托盘菜单与「设置 → 软件更新」也可手动检查，能看到当前版本 → 最新版本与更新说明；发现新版本的弹窗里也会展示「版本更新内容」，点「前往更新」可直接下载并在就绪后应用。默认只提示：下载经 SHA-256 校验，点「重启以更新」才替换程序文件。可在「设置 → 软件更新 → 自动更新」显式开启自动更新（默认关闭）：发现新版本后自动下载、校验并退出重启安装，会中断正在处理的请求。替换前旧文件备份到 `rollback/`，新版起不来自动回滚。`data/`（`ccp.db` + `config.json` + 日志）永不参与更新。断网 / API 限流时静默跳过。Windows 安装版 / 便携版支持一键重启更新（需发布 `*-Update-*.zip` 资产）；macOS 未签名不支持原位替换，提供「下载 + 在 Finder 中显示」引导。
- 桌面版未做代码签名：macOS 从网络下载的安装包**首次打开会被 Gatekeeper 误报「已损坏」**（未签名应用 + 浏览器下载的隔离标记所致，文件本身完好；右键→打开对此无效）。把应用拖入「应用程序」后，在终端执行一次：
  ```bash
  xattr -cr "/Applications/CFlow.app"
  ```
  再正常打开即可。Windows SmartScreen 可能提示「仍要运行」。

本地自行构建桌面版：

```bash
npm --prefix web install && npm run build:web   # 1) Web UI → public/
npm install && npm run bundle                    # 2) 服务端 → dist/cflow.mjs
cd desktop && npm install
npm run dist:mac   # macOS dmg（zip 同步产出，arm64 + x64）
npm run dist:win   # Windows nsis + portable（x64 + arm64；CI 上原生构建更稳）
npm run smoke      # 无窗口冒烟：拉起服务并探活（开发验证用）
```

### 方式一：Docker（服务器部署）

仓库自带 `Dockerfile` / `docker-compose.yml` / `.dockerignore`。多阶段构建：镜像内编译前端，运行层零 npm 依赖，基于 `node:22-alpine`。

**A. 直接使用现成镜像**（推荐；CI 在打 `v*` 标签或手动触发时，用原生 runner 构建 `linux/amd64` + `linux/arm64` 双架构镜像，发布到 [Docker Hub](https://hub.docker.com/r/casualness/cflow)，compose 默认拉 `latest`）：

```bash
mkdir cflow && cd cflow
curl -O https://raw.githubusercontent.com/YimoLab/CFlow/main/docker-compose.yml
# 必改：编辑 CCP_ADMIN_TOKEN 为强随机令牌（管理界面鉴权，见「安全与部署」）
#   openssl rand -hex 24
docker compose up -d && docker compose logs -f
# 升级：docker compose pull && docker compose up -d
```

> GHCR 上有一份同内容镜像 `ghcr.io/yimolab/cflow`，但默认 Private（匿名拉取需在 Packages 设置改 Public，或 `docker login ghcr.io`）。Docker Hub 镜像公开，优先用它即可。

**B. 服务器上从源码构建**（改了代码或不想依赖镜像仓库；构建约 1–3 分钟）：

```bash
git clone https://github.com/YimoLab/CFlow.git
cd CFlow
# 编辑 docker-compose.yml：注释 image: 行，取消注释 build: .
docker compose up -d --build
docker compose logs -f
```

- 容器内已设 `HOST=0.0.0.0 PORT=3050 CCP_DATA_DIR=/app/data`；compose 的端口绑 `0.0.0.0`（公网 / 局域网直接可达，管理界面由 `CCP_ADMIN_TOKEN` 保护），数据落宿主机 `./data/`（SQLite 库 + `config.json`），升级重建不丢。
- **「一键导入」在 Docker 下需挂载凭证**：自动检测只看**容器内**的 `~/.commandcode/auth.json`（root 即 `/root/.commandcode/auth.json`），宿主机的凭证默认进不了容器。想出现按钮：先在这台服务器上装好 CLI 并登录（见下节），再在 compose 的 `volumes` 加一行 `- /root/.commandcode:/root/.commandcode:ro`，执行 `docker compose up -d` 重建。非 root 用户挂 `~/.commandcode:/cc-auth:ro` 并在 `environment` 设 `CCP_CLI_AUTH_FILE=/cc-auth/auth.json`。不想折腾就直接用「批量导入」粘贴 `user_*` 密钥，效果相同。
- 监听地址 / 端口**不进**管理界面设置（被环境变量固定，设置页已禁改）：对外端口改 compose 的 `ports`；仅需本机 + 反代时可改回 `127.0.0.1:3050:3050`。
- 首次配置：浏览器打开管理界面输入 admin token 后配置，或直接编辑宿主机 `./data/config.json` 后 `docker compose restart`（HOST/PORT 不会回写进文件）。
- 更稳妥的公网形态是反代之后 + TLS。反代三要点：`proxy_set_header Host $host`（管理写操作的同源 Origin 校验依赖它）、`proxy_buffering off`（`/v1` SSE 流式）、`keepalive_timeout` ≤ 60s。
- 升级：方式 A `docker compose pull && docker compose up -d`；方式 B `git pull && docker compose up -d --build`。管理界面会自动检查 GitHub 最新版本（优先 Release 的 `latest.json`，读不到回退 GitHub API）并在顶部/设置页提示（只提示、不自动更新，按上述命令手动更新镜像即可）。备份：拷走 `./data/` 即可。
- **内存 ≤ 1GB 的服务器**：前端构建（vite + echarts）可能 OOM，请走方式 A 直接拉现成镜像，不要在服务器上构建。

<details>
<summary>服务器上安装 commandcode CLI 并登录（「一键导入」前置）</summary>

服务器上跑 `cmd login` 有个坑：登录走 OAuth，CLI 会在服务器本机的**随机端口**起一个回调服务，打印形如
`http://127.0.0.1:33925/callback` 的授权链接等浏览器访问——但服务器上没有浏览器，链接里的 `127.0.0.1`
也不指向你的电脑。两种解法：

**方法一：SSH 端口转发（实测可用）**

```bash
# 1) 本地电脑新开一个终端，把服务器的回调端口转发到本地
#    端口每次登录都随机 —— 以 cmd login 实际打印的为准
ssh -L 33925:127.0.0.1:33925 root@<服务器IP>

# 2) 在这条 SSH 会话里执行登录，复制它打印的授权链接
cmd login

# 3) 用本地浏览器打开该链接，点 Authorize 完成授权
#    （Chrome 可能弹「Local Network Access」询问，点允许）
```

> 不便开隧道时的土办法：在本地浏览器完成授权后，从地址栏复制带 `?code=...&state=...` 的完整回调 URL，
> 回到服务器上 `curl '该URL'`（code 几分钟内有效）。

**方法二：API key 登录（不经浏览器回调）**

在 commandcode.ai 网页后台（Studio → API keys）创建 API key，按 CLI 登录提示粘贴进终端即可。

> 凭证文件：`~/.commandcode/auth.json`；清除登录：`cmd logout` 或直接删除该文件。

</details>

### 方式二：裸 Node（要求 Node ≥ 22.5）

```bash
node server.mjs            # 首启会在 data/config.json 落默认配置，并在控制台打印管理界面 token
# 打开 http://127.0.0.1:3050/ 进入管理界面
```

Web 界面需要构建一次（之后 `public/` 会被服务进程托管）：

```bash
cd web && npm install && cd ..
npm run build:web
```

### 方式三：单文件 bundle

```bash
npm install                # 安装 esbuild（devDependency）
npm run bundle             # 产出 dist/cflow.mjs + dist/public/
node dist/cflow.mjs        # data/ 与 public/ 取脚本同级目录
```

### 开发模式

```bash
node server.mjs            # 后端 :3050
cd web && npm run dev      # 前端 :5173，/admin/api 与 /v1 代理到 3050
npm test                   # 176 个测试（mock 上游，无需真实 key）
```

## 接入 harness

上游密钥（`user_*`）有两种来路：

1. **已安装 commandcode 命令行并登录过**（Go 订阅用户的推荐路径）：打开管理界面「密钥管理」，软件会自动检测本机 CLI 登录（`~/.commandcode/auth.json`），点「一键导入」即可。Go 套餐没有 Provider API 权限，但 CLI 使用的 `user_*` 密钥在代理所走的 `/v1/generate` 端点上完全可用——这正是本软件能把 Go 订阅反代出来的原因。注意：检测的是**代理进程所在机器**的文件系统，服务器 / Docker 部署时需把宿主机的凭证目录挂载进容器（见「方式一：Docker」），在你自己电脑上 `cmd login` 是检测不到的；不方便挂载就直接用「批量导入」。
2. **多账户**：推荐「批量导入」——在 commandcode.ai 网页后台（Studio → API keys）为每个账号生成 / 复制密钥，回到「密钥管理」点「批量导入」，一行一个粘贴即可，无需在 CLI 里退出重登；名称自动取各账号的 commandcode 账户名，重复导入自动去重。也可在 CLI 里 `cmd login` 切换账号后点「一键导入」逐个叠加。

拿到上游密钥后，创建客户端密钥 `sk-ccp-*` 给 harness 使用（或直接使用 `user_*` 直通模式）。
管理界面无需登录（仅监听 127.0.0.1，服务端拒绝跨站修改请求）。

![密钥管理](docs/screenshots/keys.png)

### cURL

```bash
curl http://127.0.0.1:3050/v1/chat/completions \
  -H 'Authorization: Bearer sk-ccp-xxxx' -H 'Content-Type: application/json' \
  -d '{"model":"deepseek/deepseek-v4-flash","messages":[{"role":"user","content":"你好"}]}'
```

### OpenAI SDK / 任意 OpenAI 兼容客户端

```python
from openai import OpenAI
client = OpenAI(base_url="http://127.0.0.1:3050/v1", api_key="sk-ccp-xxxx")
```

> **结构化输出兼容性**（`response_format` / `text.format`）：上游是 agent 式接口，协议里没有结构化输出字段，
> `json_object` / `json_schema` 约束无法送达。代理对这两类请求返回 **400**（`invalid_request_error`，带 `param`），
> 而不是静默忽略后照常 200——客户端的降级分支（收到 400 后改走「schema 拼进提示词」的软路径）可以正常触发；
> `{"type":"text"}` 是缺省无约束形态，直接放行。需要结构化输出时，请把 JSON 形态（必要时含 schema）写进提示词自行约束。

### Claude Code（Anthropic 协议）

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:3050
export ANTHROPIC_AUTH_TOKEN=sk-ccp-xxxx
claude
```

### ZCode / OpenCode 等

任何支持自定义 OpenAI 或 Anthropic 端点的 harness，把 base URL 指向 `http://127.0.0.1:3050`，
key 填 `sk-ccp-*` 客户端密钥（或上游 `user_*`，直通模式默认开启）。

## 功能详解

### 账号用量面板

每个上游账号一张卡片，把订阅的「能用到哪」摊开给你看：

![账号用量](docs/screenshots/accounts.png)
*账号用量：三条模板条 + 信用余额三池 + 期账累计；到限转红并显示重置倒计时*

- **模板条**：5 小时滚动 / 周 / 月度三个额度窗口各一条，已用 / 上限 / 占比与重置倒计时，到顶转红标记「已超限」——月度条按套餐总额（Go=10、Pro=30、Max=150……）折算；
- **信用余额**：月度 / 购买 / 赠送三池余额与合计，低于阈值转黄；
- **期账累计**：订阅账期内的总请求、成败、成功率、总消费（信用）、平均消费与 token 明细，点卡片展开；
- **刷新**：单账号或全部手动刷新，服务端每 5 分钟自动刷新（可配），数据不过夜；
- **切到此账号**：点哪个账号，新请求就优先使用哪个账号（高于客户端密钥绑定，持久化跨重启）；该账号额度 / 窗口不可用时自动轮转到其他账号，恢复后自动切回。已在途请求继续完成，点「取消固定」恢复按绑定路由；
- **到限自动轮转**：5 小时滚动 / 周窗口到顶时代理自动换账号重试，窗口恢复自动切回。

### 模型价目与花销

模型页把官方公开价目（$/1M 输入 / 输出 / 缓存读，118 个模型）与本代理近 30 天的真实用量合在一起：
每个模型的单价、上下文、最低套餐一目了然，用过的模型直接算出**参考成本**并按成本排序，顶部汇总
近 30 天总成本 / 请求数 / tokens——哪个模型便宜好用，选型不再靠猜（参考成本 = 单价 × 本地 token
计量，订阅内实际按信用扣减）。

### 设备指纹（可视化查验）

代理不会把宿主机的真实信息（平台、Node 版本、工作目录）透给上游，而是为**每个上游密钥确定性伪造一台
Windows 设备身份**——CPU / 内存 / 时区 / MAC / MachineGuid / 主机名 / git 邮箱，哈希算法与官方 CLI
逐字对齐（同盐 `command-code:device-fingerprint:v1`）。同一密钥无论重启、多实例、停用数周后恢复，
上游看到的始终是同一台设备；「换设备」本身就是可疑信号，所以指纹由 key 派生而非随机。

管理界面「设备指纹」页把这一切摊开给你看：统一设备档案、每个 key 伪造出的具体形态、thumbmark 与各
信号哈希、指纹 / 生命周期事件的上报时间与结果、下次刷新时间——是不是真做了，打开页面即可验证。

![设备指纹](docs/screenshots/fingerprint.png)

指纹状态为运行时数据，进程重启后按需重建；页面仅显示启动后使用过的密钥，key 只展示前 8 位前缀。
如需成批更换全部伪造身份（不换真实 key），配置环境变量 `CC_FINGERPRINT_SALT` 即可。

### 额度耗尽自动轮转

客户端密钥优先使用绑定的上游密钥；当上游明确返回「额度用尽」（402）时，自动切换到其他启用中的上游密钥并当场重试，被耗尽的密钥标记为「额度耗尽」（月度额度重置后可手动重新启用）。

**窗口到顶**（429）同样换账户：判定看额度码（如 `USAGE_EXCEEDED` / `RATE_LIMITED`）或报文里的额度措辞
（如 `usage limit / limit resets at …`），重置时间优先取 `rateLimit.reset`，其次取报文里的 ISO 时间；这类耗尽做运行时标记，重置或用量刷新确认
释放后自动切回。**额度耗尽回 200** 也认：上游把 `no credits remaining` 塞在 SSE 事件里时，状态码是 200，
代理转发前会窥探响应首段（≤16KB / ≤3s，见到正文立刻放行），命中错误事件就按信用耗尽处理。
**月度信用**归零由用量刷新发现（剩余为 0），标记到当期结束，补上额度后自动解除。

客户端绑定密钥、已入库的直通 `user_*` 和已入库的配置默认密钥均参与；单笔请求可依次尝试多个备用账号，
每个账号最多尝试一次，全部受限时返回错误。也可在「账号用量」面板「切到此账号」固定承接账号（优先级
高于绑定，持久化跨重启；固定与绑定都不是硬性——停用或耗尽时会按同一套可用性规则兜底，恢复后自动
切回）。瞬时限速（429）与请求类错误（模型不可用、地区限制、`Bad Request` 等）不触发轮转，每枚密钥
保持独立设备指纹与会话。

总览在代理请求完成后自动更新请求数、Tokens、最近请求与实际使用的账号，断线时每 5 秒补拉。24 小时
图表统计完整的过去 24 小时，不受最近请求的分页限制；总 Tokens 为输入加输出，缓存命中已包含在输入中，
不重复相加。

## 配置

配置文件 `data/config.json`（首启自动生成；环境变量优先级更高）。

| 键 | 默认 | 说明 |
|---|---|---|
| `port` | `3050` | 监听端口（env `PORT`） |
| `host` | `127.0.0.1` | 监听地址（env `HOST`）；改 `0.0.0.0` / 局域网 IP 即对局域网开放代理与管理界面（桌面版同样生效，见「安全与部署」） |
| `apiBase` | `https://api.commandcode.ai` | 上游地址（env `CC_API_BASE`） |
| `clientVersion` | `1.96.2` | 对外自报的 CLI 版本（env `CC_CLIENT_VERSION`），过上游最低版本闸门；协议形状同为 1.96.2 |
| `projectSlug` | `cflow` | x-project-slug（env `PROJECT_SLUG`） |
| `apiKey` | 空 | 上游 key 兜底：请求不带凭据时使用（env 无，仅配置） |
| `logFile` / `logLevel` | 空 / `info` | 日志文件与级别（env `LOG_FILE`） |
| `useProviderModels` | `true` | 动态拉取模型列表（env `CC_USE_PROVIDER_MODELS`） |
| `useProviderModelsWithPlanFilter` | `false` | 使用当前 API Key 的订阅套餐过滤模型列表 |
| `modelRefreshIntervalMs` | `300000` | 模型列表缓存时长 |
| `zdr` | `false` | 附加 `x-cmd-zdr: 1` 头走 ZDR 通道（env `CMD_ZDR=1`） |
| `upstreamProxy` | 空 | 上游 HTTP 代理，如 `http://127.0.0.1:7890`（env `CC_UPSTREAM_PROXY`）：仅 CC 上游请求走 `http://` CONNECT 隧道，本机 `/health` 与 npm 版本检查不走 |
| `cliMode` / `cliSessionMode` | `agent` / `interactive` | 信封与 lifecycle 枚举（env `CC_CLI_MODE` / `CC_CLI_SESSION_MODE`） |
| `fingerprintSalt` | 空 | 成批更换设备指纹的逃生口（env `CC_FINGERPRINT_SALT`） |
| `deviceProjectDir` | 内置 Windows 路径 | 伪造项目目录（env `CC_DEVICE_PROJECT_DIR`） |
| `emptySystemPlaceholder` | `true` | 无 system 时发空格占位，阻止上游注入 7.5K 默认提示词 |
| `allowDirectUpstreamKey` | `true` | `user_*` 直通开关；关闭后只认客户端密钥 |
| `logRetentionDays` | `30` | 请求日志保留天数 |
| `titlebarStyle` | `auto` | 桌面版标题栏风格：`auto` / `windows` 为 Windows 自绘，`mac` 为仿 macOS 交通灯；仅非 macOS 生效，macOS 始终使用系统原生标题栏 |

上游自 1.96.0 起按 `x-command-code-version` 做最低版本闸门，协议已对齐 `command-code 1.96.2`
（`/v1/generate` 等 `/v1` 路由；`/alpha` 只保留账号用量与 whoami 探活）。`x-command-code-version`
与 lifecycle 的 `cliVersion` 默认启动时从 npm 拉取并每 24 小时刷新，失败保留当前值；可用
`CC_VERSION` 固定、`CC_VERSION_REFRESH_MS` 调间隔、`CC_VERSION_URL` 换源。

### 运行时旋钮（仅环境变量）

| 变量 | 默认 | 说明 |
|---|---|---|
| `CCP_DATA_DIR` | 脚本同级 `data/` | 数据目录（SQLite 库、配置） |
| `CC_MAX_BODY_MB` | `100` | 请求体上限（MB） |
| `CC_MAX_TOOL_IMAGE_MB` | `6` | Responses 工具截图每请求预算（MB）：从最新往前保留，超预算的老图换占位说明，至少保留一张；`0` 关闭裁剪（只作用于工具截图，不影响用户图片） |
| `CC_MAX_INFLIGHT` | `0`（不限） | 在途请求数上限，超限 503 + Retry-After |
| `CC_STREAM_IDLE_MS` | `30000` | 流式读空闲超时 |
| `CC_NONSTREAM_IDLE_MS` | `90000` | 非流式读空闲超时 |
| `CC_UPSTREAM_RETRY_MAX` | `2` | 上游闪断重试次数，`0` 关闭（仅 chat 路径、未向下游写字节前） |
| `CC_UPSTREAM_RETRY_BASE_MS` | `400` | 重试退避基数，第 n 次等待 n×该值（ms） |
| `CC_CLIENT_DRAIN_TIMEOUT_MS` | `0`（关） | 客户端不读响应时的排空超时 |
| `CC_KEEPALIVE_TIMEOUT_MS` | `65000` | keep-alive（反代侧须小于它） |
| `CC_VERSION` | 空 | 固定 `x-command-code-version` / lifecycle `cliVersion` 的版本号；设置后关闭自动拉取 |
| `CC_VERSION_REFRESH_MS` | `86400000`（24 小时） | 自动拉取最新 `command-code` 版本的间隔；`0` 同时关闭启动拉取与定时刷新 |
| `CC_VERSION_URL` | npm `command-code/latest`（失败时回退 `registry.npmmirror.com`） | 自定义版本源，返回带 `version` 字段的 JSON |

## 安全与部署

- **上游 key 明文存储**：调用上游必需，`data/` 目录请保持权限私有（600/700），不要提交到任何仓库。
- **管理 API 鉴权（按部署形态）**：
  - 裸 Node / 桌面版：免登录（仅回环默认），写操作由同源 Origin 校验挡跨站请求（CSRF）。
  - Docker / 公网：设 `CCP_ADMIN_TOKEN` 环境变量后，管理界面与 `/admin/api/*` 要求 `Authorization: Bearer <token>`（浏览器首次打开会弹令牌输入；SSE 日志流用 `?token=`）。docker-compose 模板已带此配置，**公网部署必须改成强随机值**（`openssl rand -hex 24`），保留模板默认值 `change-me` 时启动日志会持续告警。仅设该变量才启用鉴权，不影响裸跑。
- **默认只听 `127.0.0.1`**（裸 Node / 桌面）：把 `host` 改成 `0.0.0.0` / 局域网 IP 后，代理与管理界面随监听地址一起对网络开放（桌面版同样跟随此配置，启动日志有醒目告警）——仅部署在受信网络；公网暴露请置于反向代理之后加 TLS 与访问控制。写操作有同源 Origin 校验挡浏览器跨站请求（CSRF）：局域网设备用 `http://<本机IP>:<端口>` 打开管理页可正常操作，第三方网站发起的写请求返回 403。
- **客户端密钥（`sk-ccp-*`）只存哈希**；设置接口不回显任何明文密钥（`apiKey` 只报有无）。
- **日志与界面不落消息正文**，密钥一律掩码显示。

### 内存与部署（公网必读）

请求体在转发前存在多份副本（实测峰值 ≈ body × 5.1~7.4）：默认 100MB 上限意味着**单个请求最坏可吃 ~550MB**。
公网 / 多用户部署请：

1. 反代层限制 body 大小（nginx：`client_max_body_size`）；
2. 限制在途请求数（nginx：`limit_conn`，或 `CC_MAX_INFLIGHT`）；
3. 反代 `keepalive_timeout` 设为 60s 以内（小于本服务的 65s）。

## 界面设计

Web 管理界面采用 **鉴枢（AuthNexus）设计系统 v0.1.0**，全站只有这一套主题：`data-theme="light"` 为
明亮模式，`data-theme="dark"` 为暗黑模式，右上角按钮一键切换并把偏好写入 `localStorage`。设计系统
资产位于 `web/src/design/`，主题桥接层为 `web/src/design/authnexus-theme.css`，完整副本为
`web/src/design/authnexus-scope.css`，使用说明见 `web/src/design/README.md`。

## 许可

MIT（本项目）。协议层派生自 [MAXeaglet/commandcode-proxy](https://github.com/MAXeaglet/commandcode-proxy)（MIT），
vendored 基线 `9bdfafc`，详见 [NOTICE](./NOTICE) 与 [LICENSE](./LICENSE)。

---

## 来源声明

本仓库是基于 [learningdog1/CommandCodeGo-manager](https://github.com/learningdog1/CommandCodeGo-manager) 的二次修改版本，原作者版权归原作者所有。
