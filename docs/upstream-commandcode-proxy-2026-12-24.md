# commandcode-proxy 上游对齐调研（2026-12-24）

- 落地状态：第一梯队 4 项（`a474cbc`、`40b338e`、`7e5c261`、`ce5dc48`）已移植并补回归测试；追加落地 `3cefa6b`（tool 名别名清理）、`ce5a217`+`639fc6e`（上游闪断透明重试）、Responses 图片通道整组 `2eccdbf`→`aa4a3c1`+`7f6bf21`+`8c45a05`、API v1 / 1.96.2 整套（`18c7484`+`553b09b`+`fecbba3`+`5ab921d`）、以及模型套餐过滤一组（`f453bc5`+`2cb67b7`+`7470e28`+`768a67d`+`82ff5f7`+`8f565eb`+`5ab921d`）、上游代理（`82eaa11`+`b0e7cc4`+`cce214d`）与自动版本刷新（`95cb00a`）；下文行号与描述基于移植前代码。
- 本地：CFlow v0.1.16，HEAD `fbccabb`（2026-12-23 16:29）
- 参考：<https://github.com/MAXeaglet/commandcode-proxy>，HEAD `c0c50af`（2026-12-21 14:48，Merge pull request #53）
- 本地自述基线：`9bdfafc`（2026-09-16 09:13）——本地 `README.md:14-15` 与 `NOTICE` 的“协议层派生基线”。

## 一句话结论

本地停在上游 2026-09-16 的 `9bdfafc`；参考库此后又走了 **65 个提交、26 个文件、+5660 / −486 行**（其中单文件 `proxy.mjs` +1809 / −394，3342 → 4757 行）。值得借鉴的几乎都在**协议正确性与线上可靠性**，不是界面功能：

1. **`command-code 1.96.2` / API v1 整套对齐**（`18c7484`、`553b09b`、`fecbba3`、`5ab921d`）——本地已经用 `5b92244` 绕过了版本闸门，但不是完整 v1 形状。
2. **Responses 图片通道**（`2eccdbf`、`7f6bf21`、`8c45a05`、`aa4a3c1`）——本地 `responses.mjs:109` 把工具结果里的图片 `JSON.stringify` 成文本；参考修过一张 2.76MB 截图撑成 1.92M token、打穿 1M 上下文的真机事故。
3. **上游闪断透明重试**（`ce5a217`、`639fc6e`）——未向下游写字节前的连接层闪断由代理内部重试，而不是让客户端重发整段上下文。
4. **finishReason 净化 / 零输出 / tool_choice: none 等一批小而准的修复**。

核对方法（可复现）：

```powershell
git clone https://github.com/MAXeaglet/commandcode-proxy $env:TEMP\commandcode-proxy-ref
git -C $env:TEMP\commandcode-proxy-ref diff --stat 9bdfafc..HEAD
git -C $env:TEMP\commandcode-proxy-ref log --no-merges --reverse --format="%h %ad %s" --date=short 9bdfafc..HEAD
```

> 上游是单文件 `proxy.mjs`；本地已拆成 `src/protocol/*`、`src/routes/*` 等模块，**不能直接 cherry-pick**。把每个 commit 的 diff 当规格，移植到本地同名逻辑上；`test/*.test.mjs` 的用例可直接改编当回归用例。

---

## P0：优先借鉴（按价值）

### 1. API v1 + command-code 1.96.2（`18c7484` 主包，`553b09b`、`fecbba3`、`5ab921d`）

**本地现状**：`src/config.mjs:17` 的 `DEFAULT_CLIENT_VERSION = '1.96.2'`，但 `src/protocol/upstream.mjs:12` 的 `CC_PROTOCOL_VERSION = '1.53.1'`（注释明说“对外自报 1.96.2，协议形状仍按 1.53.1”）；`src/config.mjs:32` 的 `apiPrefix` 默认 `alpha`，`src/protocol/upstream.mjs:19-23` 的 `apiUrl()` 拼前缀。这是本地 `5b92244`（2026-12-15，fix(protocol): 适配上游 1.96 版本闸门）打的折中：拆开 clientVersion 与 protocol version 两个字段，并新增 `CC_API_PREFIX` 开关。

**参考在 `18c7484` 里把其余整条链一起搬了**：

- `CC_PROTOCOL_VERSION` 从 `1.53.1` → `1.96.2`；`x-command-code-version` 带真实协议版本（本地 `getClientVersion()` 已自报 1.96.2，这部分等价）。
- 所有接口从 `/alpha/*` 改 `/v1/*`：`/v1/generate`、`/v1/fingerprint/record`、`/v1/lifecycle-events`、`/v1/web-search`。`apiUrl` 的 `apiPrefix` 缺省值去掉，默认直走 v1。
- 每处请求都补 `x-cli-surface: cli`（本地已由 5b92244 在 `upstream.mjs:331` 等处补了，可对表）。
- 四个读取流事件的 switch 都补 `cache-write-tokens` 静默处理（unknown 事件的 400 来源）：chat SSE、Anthropic translator、messages、responses。
- **模型目录（`/provider/v1/models` → `/v1/models?view=client`）改为匿名请求**：不要 Authorization，`accept: application/json`；带 `if-none-match: "<catalogVersion>"`，304 时只续 TTL；200 时验证 `catalogVersion`（`/^[\x21\x23-\x7e]+$/`）、非空模型 id；`name: m.name || m.id`；失败/异常时保留上一份有效快照及其 ETag（`553b09b`），并发抢跑不能用旧快照覆盖新的。这是 `1.96.2` CLI 的模型发现新行为，本地 `models.mjs:136-221` 还是旧的 `fetchModels/refreshModels`。
- **`403 upgrade_required` 不要再折成 401**：本地 `src/protocol/upstream.mjs:201-212` 的 `CC_STATUS_MAP` 把 403 映射成 `401 authentication_error`，客户端会把它当鉴权失败。`fecbba3` 改为保留 403 / `type: upgrade_required`，透传 `code`、`minVersion`、`docs`，三协议（chat/messages/responses）的 `mapCcEventError` / `send*Error` 都带 extra。
- `useProviderModelsWithPlanFilter` 开启时，`hidden` 的模型不出现在模型列表（`5ab921d`）。

**怎么吃**：这条改动大（`18c7484` 的 `wire.test.mjs`/`endpoints.test.mjs` 约 400 行测试），但本地已有 5b92244 的过渡态，最省事的路径是对照参考把 protocol 版本、路径、事件枚举、模型目录、错误码一次补齐，然后删掉 `apiPrefix` 双轨。不要只改 `CC_PROTOCOL_VERSION` 常量。

### 2. Responses 的图片通道（`2eccdbf` → `aa4a3c1`，`7f6bf21`，`8c45a05`）

**本地现状**：`src/routes/responses.mjs:104-111` 的 `function_call_output` 分支把 `item.output` 非字符串时 `JSON.stringify(item.output)` 塞进文本。图片（`input_image`，`image_url: data:image/...;base64,...`）因此变成文本。

参考真机事故：Codex Desktop 一张 2.76MB 的 `screenshot.png` → 1.92M token → 400 `maximum context length is 1048576 tokens ... 1986800 tokens (1922800 in messages, 64000 in completion)`。参考的修法要成套看：

- `2eccdbf`（#54）：**工具结果图片按 CLI 线格单发**——`function_call_output` 的 `content` 数组里遇 `input_image`，把图块从 tool result 提出，转成紧随其后的 `user` 消息 `{ type: 'image', image: 'data:<mime>;base64,...', mimeType }`；tool result 本体只留 `{ type: 'text', value }`。大 data URL（>256KB，官方 CLI 同阈值）也提取。`CC_MAX_TOOL_IMAGE_MB=6`：**从最新往旧**保留，至少 1 张，裁掉的用 `[older tool screenshot omitted: image budget exceeded]` 占位，只对 `_toolImage` 生效、用户图不占预算，0 关闭。
- `7f6bf21`：`message` 分支的 `input_image` 也被 `responsesTextOf` 静默丢了，转成 chat 的 `image_url`（只有图没有文本时不要塞空 text；assistant 图仍丢）。
- `8c45a05`：**并行 tool_call 的图要全部累计到所有 tool_result 之后**再发；否则紧跟每条的 user 图打断 `tool_result` 序列 → 上游 `Tool result is missing for tool call ...`。用 `pendingToolImages` + `flushToolImages()`。
- `aa4a3c1`（#56，**#54 的回归，必须一起搬**）：#54 提前发 `response.created` 使 `translator.started` 恒 true，导致零输出防护失效（空响应被报 `response.completed`）。判据要改成 `hasOutput = outputIndex > 0 || doneItems > 0`；`translator.fail()` → `response.failed`（`status: failed`、`error.code: upstream_error`）并 `res.end()`；非流式仍 429。本地 `responses.mjs:600` 的 `translator.outputTokens === 0 && !translator.started` 正是这个旧判据。
- 若连 #50 重试一起搬，还要带 `639fc6e`（#55）：`res.on('close')` 监听器要移到重试循环前、无条件挂一次，不然响应头前闪断等重试期间不释放。

**落地备注（2026-12-24）**：整组已移植到 `src/routes/responses.mjs`，新增/搬运 `responses-tool-image.test.mjs`（含并行多 tool_call 图片顺序回归）、`responses-user-image.test.mjs`、`responses-zero-output.test.mjs`、`responses-stream-early.test.mjs`。与上游单文件版本的一个差异：本地 `forwardWithRotation` 在返回 200 响应前还会做最多 `PEEK_MAX_MS=3000` 的 `peekEarlyError`（额度流内错误识别依赖它），所以 `response.created` 实际最早约 3s 后发出，而不是参考真机的 0.04s；静默期心跳与零输出 `response.failed` 仍按预期生效。若以后要把 3s 也压掉，需要把 early-error 窥探与路由层早发事件解耦（本轮未改轮转语义）。

### 3. 上游闪断透明重试（`ce5a217`，`639fc6e`）

本地无 `CC_UPSTREAM_RETRY` 等字样；参考只覆盖 `/v1/chat/completions` 的 chat 路径。

- **条件**：传输层闪断（`terminated` / `ECONNRESET` / `UND_ERR_SOCKET` / `socket hang up` / `other side closed` / `fetch failed`）+ **尚未向客户端写任何字节**（流式看是否已写 header/事件，非流式看 `!headersSent`）+ 客户端未断 + 未达上限。
- **绝不能在已写下游之后重试**；`STREAM_IDLE_TIMEOUT` 的 429 不重试。
- 每次新 `AbortController`，`res.on('close')` 只首次清理；默认 `CC_UPSTREAM_RETRY_MAX=2`（共 3 次，`0` 关），`CC_UPSTREAM_RETRY_BASE_MS=400`，第 n 次 `n×400ms`。
- 另 8 处 `reader.cancel()` 要 `.catch(() => {})`，免 unhandled rejection。
- **必须带 `639fc6e`**：`res.on('close')` 监听器原来在 attempt===1 成功拿响应头后才挂，响应头前闪断时不挂泄漏；移到 `attemptLoop` 前无条件挂一次。这条是 #50 的回归。

### 4. finishReason 净化（`a474cbc`）

- 本地 `src/protocol/upstream.mjs:155-163` 的 `mapFinishReason` 对未知值原样 `return r`；`toOpenAIFinishReason:357-359` 只把 `pause_turn` 折 `length`，`error` 会原样透传成非法枚举。参考：
  - `finishReason: 'error'` → `upstream_error`；
  - 其它未知值（实测有 `other`）→ OpenAI 侧 `toOpenAIFinishReason` 折 `stop`，并 log `Unrecognized upstream finish reason`；
  - chat 流 SSE 写出前过 `OPENAI_FINISH_REASONS` 白名单；
  - `incompleteDetail` 只把 `upstream_error` 当“没正常完成”（原来未知会被折成 502 谎报截断）。
- 三协议（chat/messages/responses）的所有 `mapFinishReason` 调用都覆盖。

---

## P1：同批的高性价比修复

### 5. `tool_choice: 'none'` 不发 tools（`40b338e`，另有重复 `ef921ec`）

本地 `src/routes/messages.mjs:230` → `openaiReq.tool_choice = 'none'`；`src/protocol/envelope.mjs:199-210` 的映射把 `'none'` 变成 `{type:'none'}`，且 `tools` 仍然全量下发 → CC 报 400。参考改为：`tool_choice === 'none'` 时 **清空 tools 并省略 `tool_choice`**；同时释放 `respReq` 内存（#31）。改动很小。
另 `3cefa6b` 把 `toWireToolName` 整个删除（本地 `envelope.mjs:219-225` 还在改名：`bash_output→shell_output` 等），CLI 已不重命名工具名，这条也是可顺手的清理（若删需确认旧翻译依赖的用例）。

### 6. 指纹 cpuCount 用逻辑处理器数（`7e5c261`）

本地 `src/protocol/fingerprint.mjs:6-21` 的 15 项 `FINGERPRINT_CPUS` 全是物理核心数（且逐项核对无一对），`119` 行 `cpuCount: cpuEntry.cores`，`77` 行 `fpPickIndex` 也用 `cores`。真实 CLI 用 `os.cpus().length` = 逻辑线程数：Ultra 9 285H 16核=16线程、Ultra 7 155H 16核22线程。参考新增 `threads` 字段并改 `cpuCount` 用 `threads`（`cpuModel + cpuCount` 是明文可交叉核对项）。15 行表要重抄。

### 7. 无 session 头时从请求体派生 session_id（`ce5dc48`，另有 `92ead01` 花括号清理）

本地 `src/protocol/session.mjs:43-56` 的 `getSessionId(apiKey)` 没有 body 参数，`upstream.mjs:313` 调用也不传 body；没有 header 时 `ensureSession` 每次随机 UUID（12h+jitter 一换），提示缓存命中差。参考 `deriveSessionId(apiKey, ccBody)`：`sha1(apiKey \0 model \0 system 文本块 \0 首个非 user 消息前连续 user 文本、\0 分隔)`，取前 16 字节设 UUID v4 位格式化为 `xxxxxxxx-xxxx-...`；`getSessionId(headers, apiKey, promptCacheKey, ccBody)` 无头时 fallback derive，`forwardToCC` 传 body；启动日志改 `content-derived x-session-id`。要注意无头请求派生后同前缀请求共享 session 是目的（提示缓存），不是 bug。

### 8. 模型套餐过滤一组（`f453bc5` + `2cb67b7`、`7470e28`、`768a67d`、`82ff5f7`、`8f565eb`、`5ab921d`）

新增 `useProviderModelsWithPlanFilter` 开关（默认 false）：读订阅 planId / pricing 表 → 只显示该套餐可用模型；同 API key 并发只发一次订阅请求、RSC 全局缓存（`768a67d`）、失败不缓存并用过期缓存兜底（`8f565eb`）、TTL 内不重复请求（`7470e28`）、provider 前缀不匹配及 name 匹配兜底（`2cb67b7`/`82ff5f7`）、hidden 过滤（`5ab921d`）。本地已有模型价目页，这套和它很贴。

### 9. Anthropic 的 server-side web_search（`59c7289` + `645df87`）

默认把 `web_search_20250305`、`web_fetch_20250910` 从 tools 剥掉；`CC_WEB_SEARCH=1` 时走 CC 自带 `/v1/web-search`：模型发 `server_tool_use` → 代理执行 POST → 回 `web_search_tool_result` → 把结果塞 history 重发 generate → 续写，支持 `max_uses`、`allowed_domains`、usage counts，流式+非流式（`645df87` 补非流式，dsh 强走非流式）；timeout 默认 8s，每次搜索 = 1 次 web-search + 1 轮 generate。web_fetch 没做。量大（约 1000 行），看需求。

### 10. 上游 HTTP(S) 代理（`82eaa11`、`b0e7cc4`、`cce214d`）

`upstreamProxy` 配置 / `CC_UPSTREAM_PROXY`：只为上游请求走代理（`/v1/generate`、`/v1/fingerprint/record`、`/v1/lifecycle-events`、`/provider/v1/models`，不代理 npm/health）；只支持 `http://` 的 CONNECT 隧道（`node:https` 自建，不引第三方库），每请求独立连接，TLS 证书按目标主机校验；日志脱敏密码、启动校验、空 body 状态。部署可用。

### 11. 自动拉最新 CLI 版本（`95cb00a`）

启动/每 24h 从 npm `command-code` latest（fallback npmmirror）自动更新 `CC_VERSION`；`CC_VERSION_REFRESH_MS`、`CC_VERSION_URL` 可配；失败保留现值。本地同名 `CC_VERSION_REFRESH_MS` 现在只用于 drift 告警（`upstream.mjs:75`），不是自动拉版本。二选一：作为运维便利，不影响主链路。

---

## P2：剩余按需翻 diff 的小条目

- `fc5d72b` 上游 `User-Agent: cli` + `threadId` 与 `x-session-id` 同值；`18109b1` 预请求也发 UA cli（本地多已具备）。
- `f229a0c` 流空闲超时不要 destroy 客户端连接、`2ae5f13` keepAliveTimeout（本地 server 120-125 已 65s）、`31ce5e2` 413 带实际体积 — 多为本地已有或在单文件里已带。
- `fb44078` 线上日志噪音、`cce214d` 代理日志脱敏。
- `b0e7cc4` #20 请求树提前释放（内存）。
- `0591973` 把 `CC_MAX_BODY_MB` 默认还原 100MB。
- `383aed8` → `3cefa6b` tool 名别名表从有到无（见 P1-5）。
- `26fbae0` CI Node 22/24 + Bun job、`test:bun` script。

## 建议落地顺序

1. **先做 1 小时级的小修**：`a474cbc` finishReason、`40b338e` tool_choice none、`7e5c261` cpuCount、`ce5dc48` session 派生、`3cefa6b` 清别名。每条带参考的测试用例搬过来。
2. **再做两块独立大项**：`ce5a217`+`639fc6e` 重试；`2eccdbf`→`aa4a3c1`+`7f6bf21`+`8c45a05` 图片链。**必须成组**，取一半会带回归。
3. **最后做 API v1 / 1.96.2 整套**：`18c7484`→`553b09b`→`fecbba3`→`5ab921d`。这条会碰到本地的 `apiPrefix`/双版本过渡设计，先定“正式切 v1、删过渡”，再动常量。
4. 有产品需求再看 `useProviderModelsWithPlanFilter` 和 `web_search`；部署有需求看 `upstreamProxy`。

> 不要照抄上游 README 的“已全部 1.96.2”的描述当本地现状：本地只做到 clientVersion 自报 1.96.2，wire 形状还是 1.53.1（`upstream.mjs:12` 注释自己都写明了）。
