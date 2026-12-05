# 11 · 服务器部署与 v2A 持久化服务端化（2026-12-04/05）

> 承接 [03-development-roadmap.md](03-development-roadmap.md)（P0-P3 总纲）、[05-strategy-chat-client-vs-agent.md](05-strategy-chat-client-vs-agent.md)（对话客户端战略）、[09-data-layer-p1.md](09-data-layer-p1.md)（数据层实施）。
> 本文档记录 2026-12-04/05 会话全程：从「结合 tailnet 资料的部署分析」到 v0 静态部署、v1 私有 API 网关、v2A 会话持久化服务的完整实施，含关键决策的思考链、实测数据与踩坑记录。所有改动落在 `server-persistence` 分支。
>
> 服务器：腾讯云 CVM vm-0-8-ubuntu（2C4G，Ubuntu 22.04，公网 111.231.2.101）；组网：Tailscale tailnet（后缀 `tailf9dea8.ts.net`）。

---

## 一、会话脉络与决策链总览

本次会话经历了五个阶段，每阶段的转折点都由一个明确的问题驱动：

| 阶段 | 驱动问题 | 结论 |
|---|---|---|
| ① 部署分析 | tailnet 环境下「网页版部署 + 仅个人 PC/安卓访问」怎么落地 | 访问控制/传输加密/多端可达全部由 tailnet 承担；核心决策变为**选哪个访问源** |
| ② 范围收敛 | 用户明确「现阶段目的：使用简单的网页版 AI 对话平台」 | 放弃选型讨论，直接部署本项目；v1-v3（反代/同步/PWA）全部不碰 |
| ③ 功能解锁分析 | 「部署在服务器、只有我的设备能访问，可以开启哪些功能」 | 信任模型变化 → 网关令牌、同步、PWA 从"不该做"变"可以做"；但净化渲染等底线不变 |
| ④ 定位放松 | 用户明确「零后端定位没有那么重要」 | 数据主场问题成为核心分岔；**树合并同步方案蒸发**，v2A 持久化取代原方案 B |
| ⑤ 实施 | 「实施」→「继续实施」 | v0 → v1 → v2A 三步全部落地并验证；分支推送 GitHub 待 PC 端 review 合并 |

被明确否决的方向（记录在案，避免重复讨论）：

- **APK 壳化**（`server.url` 指向服务器）：Capacitor 文档明示 `server.url`/`cleartext` 仅供 live-reload、「not intended for production」；Android API 28+ 默认禁明文；APK 数据在 `https://localhost` 源下换源即失；VPN 断开时壳打不开。APK 维持本地模式不动。
- **basic auth / 公网域名**：tailnet 已用 WireGuard 设备身份完成认证，应用层零鉴权代码。
- **PWA（v3）**：2026-12-05 明确「不需要做」。分析已备（manifest + SW 离线壳，HTTPS 源已就绪，半天工作量），需要时随时可启。
- **自建会话后端改成 LibreChat 形态**：服务端化按本项目自己的架构走（会话整文档 + LWW），不引入多用户账号体系——tailnet 就是 ACL。

## 二、服务器基线（实施前只读实测）

| 项 | 实测值 | 对决策的影响 |
|---|---|---|
| UFW | 默认拒绝入站；`tailscale0` 全放行（v4+v6）；公网仅 22/80/443 + 41641/udp | 绑 `0.0.0.0` 的新端口自动仅 tailnet 可达，零防火墙改动 |
| tailnet | MagicDNS 开（`tailf9dea8.ts.net`）；HTTPS Certificates **初始未开**；节点密钥 2027-05-26 到期；4 设备（服务器/PC「琼若」/redmi-k90/racknerd） | HTTPS 需管理后台手动开启（用户已开）；密钥到期服务器会掉出 tailnet |
| Nginx | 1.18.0，仅 portfolio 站，占 `0.0.0.0:80/443` | 新服务只能用其它端口；实测绑 `100.113.149.75:443` 报 EADDRINUSE → serve 不能用 443 |
| 资源 | 2C / 3.6G（可用 1.7G）/ 盘剩 30G；Docker 29、Node 20、pnpm 10、PG14 已装 | 项目要求 Node ≥22.12 → 需独立工具链 |
| 上游连通 | `api.deepseek.com` 0.16s 通；`api.anthropic.com` 403 "Request not allowed"；`api.openai.com` 超时 | 服务器端只能直连 DeepSeek；多模型需经 racknerd 出海 |
| racknerd 路径 | `tailscale ping` 走 `DERP(lax)` 中继 ~158ms，无直连 | 出海跳板可用但延迟高；不影响当前单模型架构 |
| DeepSeek CORS | 预检对 tailnet IP、`*.ts.net`、`https://localhost` 源均回显放行（实测） | 浏览器直连上游协议上无障碍，网关是安全选择而非必需 |
| serve 行为 | `--set-path` 挂载会**剥离前缀**再转发（实施中实测发现，见 5.2） | 网关 nginx 配置据此修正 |

## 三、访问源决策（v0 的核心问题）

浏览器源（协议+主机+端口）决定密钥、API 设置与全部 IndexedDB 数据的归属，必须一次选对：

| | A：`http://100.113.149.75:8080`（nginx 站点） | B：`https://vm-0-8-ubuntu.tailf9dea8.ts.net:8443`（tailscale serve）✅ |
|---|---|---|
| 前置条件 | 无 | 管理后台开启 HTTPS Certificates |
| 安全上下文 | ✗ 非安全源 | ✓（getUserMedia 录音、PWA、crypto.subtle 全可用） |
| 证书管理 | — | serve 托管，Let's Encrypt DNS-01，自动续期 |
| 公开可见性 | 无 | 机器名+tailnet 名进 CT 日志（不含自有域名与账号，符合 03 号文档「不泄露自己域名」初衷） |
| 地址稳定性 | 节点重加 IP 可能变 | 名字稳定 |

**选 B**。代价是 CT 日志暴露 `vm-0-8-ubuntu.tailf9dea8.ts.net`，评估为可接受。

**衍生约定（重要）**：IP 地址、裸机器名、`ts.net` 域名是三个不同的浏览器源，数据互不可见。只收藏 `https://vm-0-8-ubuntu.tailf9dea8.ts.net:8443` 这一个地址。

## 四、v0：静态部署实录（2026-12-04）

### 4.1 工具链（不动系统环境）

项目 `engines: node >=22.12.0`、`packageManager: pnpm@11.9.0`，服务器系统 Node 20.20 不满足：

```bash
# 独立 Node 22（系统 Node 20 未动）
~/tools/node22/bin/node --version   # v22.23.5
# pnpm 经 corepack 按项目锁定版本激活（腾讯镜像）
export COREPACK_NPM_REGISTRY=https://mirrors.tencentyun.com/npm
```

### 4.2 构建与发布

- 分支事实：「网页版」不是独立分支——`main` 是官方原版 v0.1.2（4 commits），全部定制（P0 五项、流式落盘、消息树、会话设置、Telegram 视觉、101+ 测试）都在 `android-capacitor`。**部署必须构建 `android-capacitor`**，顶端 `72b6a95`。
- `pnpm build`：rspack 2s，产物 4.7MB / 156 文件；`publicPath: 'auto'` 按访问地址自适应，任意端口可用。
- 发布：`rsync dist/ → /var/www/chat-demo`（www-data 属主）+ `tailscale serve --bg --https=8443 /var/www/chat-demo`。

### 4.3 验证与踩坑

- 服务器自身 curl 解析不了 MagicDNS（`--accept-dns=false` 属预期）→ 用 `curl --resolve` 把域名钉到 `100.113.149.75` 测试。
- 首测 `/` 超时一次：证书链首次暖场瞬态；复测稳定 200（~51ms 含 TLS 握手）。
- 全资产验证：main.js 511KB、main.css 104KB、异步分块 200；不存在路径正确 404；证书 CN 正确、Let's Encrypt YE1 签发、有效至 2027-03-05。

## 五、v1：私有 API 网关（2026-12-05）

### 5.1 设计与依据

路线图维度 5#4 原话：「Key 加密存储收益有限（真正解法是网关令牌替代）」——当时排 P3 因为需要一台可信服务器，现在有了。

代码事实核对（实施前）：

- 客户端所有端点（`/anthropic/v1/messages` 流式、`/anthropic/v1/files`、`/models`、语音）共享同一 `apiOrigin` 前缀；
- `settings.ts` 的 `normalizeApiOrigin` **特意保留子路径**（注释「支持带子路径的网关」）→ 运行时填 `https://…:8443/api` 即接入，客户端零改动；
- 鉴权头：`x-api-key`（业务端点）+ `Authorization: Bearer`（`/models` 校验）→ 两个头都要注入；
- `rspack.config.ts` 默认导出写死 `createConfig()`，烧默认 apiOrigin 需改源码造成仓库漂移 → **放弃重建，用运行时设置**（每台设备改一次，本就是 P0 设计的用法）。

架构：

```
设备浏览器 ──HTTPS──▶ tailscale serve (ts.net:8443/api, 仅 tailnet)
                          │ 剥离 /api 前缀（实测发现的行为）
                          ▼
                    nginx 127.0.0.1:9110（注入真实 key，覆盖客户端传值）
                          │ SSE 无缓冲透传
                          ▼
                    api.deepseek.com
```

### 5.2 踩坑：serve 剥离挂载前缀

`tailscale serve --set-path /api http://127.0.0.1:9110` 后实测：`/api/models` 到 nginx 时路径已是 `/models`（前缀被 serve 剥离）——初版按「透传完整路径」写的 nginx 配置全部 404，`/api/api/models` 才命中。修正：9110 是专用网关，nginx 直接 `location /` 代理根路径。

### 5.3 关键配置（`/etc/nginx/sites-available/chat-api`）

```nginx
server {
    listen 127.0.0.1:9110;
    location / {
        include /etc/nginx/deepseek-key.conf;   # 注入 x-api-key + Authorization（600 root）
        # 注：proxy_set_header 不跨级继承，include 必须在 location 内
        proxy_pass https://api.deepseek.com/;
        proxy_set_header Host api.deepseek.com;
        proxy_ssl_server_name on; proxy_ssl_name api.deepseek.com;
        proxy_ssl_verify on; proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
        proxy_buffering off; proxy_request_buffering off;   # SSE 必配，否则"转圈半分钟后整段吐出"
        proxy_read_timeout 600s; proxy_send_timeout 600s;
        client_max_body_size 32m;               # 语音 8MiB + 图片（默认 1m 会拒）
    }
}
```

### 5.4 验证

- **凭证覆盖证明**：客户端传假 key，DeepSeek 报错显示 `****E-ME`（占位符尾号）→ 覆盖生效。
- **真实流式终验**：`stream:true` 请求逐事件打时间戳——`message_start → thinking_delta` 连续到达（间隔 <50ms）→ 两级代理（serve+nginx）均无缓冲，打字机体验无损；扩展事件（thinking/ping）透传完整。
- 激活后 `/api/models` 200：返回 `deepseek-flash`（V4.1-Flash，1M 上下文）与 `deepseek-v4-pro`（**effort: low/high/max 三档**——这为后续「模型切换+推理分档」提供了实测素材）。
- nginx reload 有竞态（旧 worker 收尾期间短暂 404/401），稳定后全绿。

### 5.5 设备接入与安全备注

- 每台设备一次：API 服务地址 = `https://vm-0-8-ubuntu.tailf9dea8.ts.net:8443/api`，Key 栏任意值（如 `gw`）；未切换设备继续直连，互不影响。
- **API 调用变同源** → 对 DeepSeek 的 CORS 依赖也一并消失。
- **key 曾出现在对话记录中**：建议择机轮换（30 秒操作，客户端零改动）：

```bash
printf 'proxy_set_header x-api-key "sk-新key";\nproxy_set_header Authorization "Bearer sk-新key";\n' > /tmp/k.conf \
  && sudo install -m 600 -o root -g root /tmp/k.conf /etc/nginx/deepseek-key.conf \
  && rm /tmp/k.conf && sudo systemctl reload nginx
```

## 六、定位转折：从「零后端」到「数据主场」决策

### 6.1 思考链

原方案 B（WebDAV + 树合并同步，03 号文档方向二）的一切复杂性源于**两台设备各持真数据**。数据主场移到服务器后：

- 写入天然串行化 → **分布式树合并问题不存在了**（消息树 UI 不变，只是树随会话整文档存储）；
- E2E 加密从「必做」降为「可选」（自家服务器 + tailnet 传输，可信边界内）；
- WebDAV 不是必选（同源端点免 CORS 更贴合快照模型）；
- 工作量 3-4 周 → 1.5-2 周，**砍掉的是最难、最易出 bug 的部分**。

开源实证对照（网络调研结论）：

- **LobeChat 1.0** 走过完整的服务端化之路（IndexedDB → PostgreSQL + Drizzle），为兼容两种模式付出统一 schema（服务端 PG / 桌面 PGlite）的代价至今——单用户无需双模式，起点比它简单一个量级；
- 开源界**没有**「客户端主场 + 自建树合并同步」的成功先例（Cherry Studio WebDAV 整包覆盖被诟病，NextChat 干脆不做）——原方案 B 是无人区，服务端主场才是被走通的路；
- **Open WebUI** 是 B 形态（会话引擎上移）的最小实现样本，验证了「服务器边收流边写」的可行性。

### 6.2 后端深度分岔：A（持久化）vs B（会话引擎）

| | A：持久化后端（本次实施） | B：会话引擎后端（按需） |
|---|---|---|
| 上移内容 | 会话/附件存储（db.ts → HTTP API） | 发送循环本身（reply.ts 事件应用逻辑） |
| 流式路径 | 浏览器直连 DeepSeek（经网关），客户端边收边存 | DeepSeek → 服务器（解析+落库+转发）→ 浏览器 |
| 解锁 | 跨端一致、key 收口、服务端搜索/备份 | A 全部 + 服务端自主跑会话（定时任务/Telegram bot/后台长对话） |

**选 A 起步**：B 复用同一套库表与 API，A 的投入不会推翻；第一个 B 类需求（bot/定时任务）坐实再上移。此判断与 05 号文档「现在不做 agent，但积累的资产全是 agent 前端的资产」同构。

## 七、v2A 实施记录

### 7.1 代码事实摸底（实施前审计结论）

- `db.ts`（407 行）：全部 IndexedDB 触点收敛于此；DB_VERSION 11 + 空迁移注册表；stores：`sessions`/`sessionSummaries`（含 fileIds 多值索引）/`files`（**Blob 原件**）/两个 staging。
- `store.ts`（1191 行）：`persist()` 是唯一写汇点（unsavedSessions/saveTasks/streamFlushes 编排）；`historyEpoch` 守卫导入替换并发；`settleInterrupted` 处理中断回复。
- `types.ts`：`Session.updatedAt`（epoch ms）现成可做 LWW；消息树字段（`parentId`/`selectedChildId`/`rootMessageId`）。
- **附件原件是 Blob**（`StoredFile.blob`）→ 只同步会话 JSON 会让换设备丢缩略图 → 文件必须同步；而导入链路本就容忍「本地无原件」（只展示文件名）→ **懒下载有官方语义支撑**。
- GitHub SSH 凭证可用（`id_ed25519_github` → cassius756）。

### 7.2 后端（`server/`，新目录，~300 行，零框架，唯一依赖 `pg`）

```
浏览器（IndexedDB 仍是工作存储）
   │ 同源 /data（serve :8443 第三挂载点，仅 tailnet）
   ▼
chatdemo-server（systemd，只听 127.0.0.1:9111，Node 22）
   ▼
PostgreSQL 14：sessions(jsonb 整文档) + deleted_sessions(墓碑) + files(bytea 原件)
```

协议（刻意贴合客户端数据形状，不做行级拆解）：

| 端点 | 语义 |
|---|---|
| `GET /healthz` | 探活（客户端据此整体启用/停用同步） |
| `GET /sync` | 会话索引（id/updatedAt/createdAt/title）+ 现存墓碑；顺带清理 >90 天墓碑 |
| `GET/PUT /sessions/:id` | 整文档存取；PUT 走 **LWW**（`ON CONFLICT … WHERE updated_at <= $2`，等号让重命名镜像可落地）；墓碑存在返回 409 拒绝复活 |
| `DELETE /sessions/:id` | 删会话 + 写墓碑（同事务） |
| `GET/PUT /files/:id` | 附件原件 bytea；PUT 幂等覆盖 |

安全细节：路由 id 白名单正则；会话体 16MB / 文件 32MB 上限（与网关对齐）；最小结构校验（id 匹配 + updatedAt 数值 + messages 数组），深度结构交给客户端打开时的 `normalizeSession`；只听 127.0.0.1，访问控制完全交给 serve/tailnet。

测试：`node --test` 集成测试 8 项（对 `chatdemo_test` 库），覆盖往返、id 不匹配 400、LWW 拒旧、墓碑防复活、sync 索引、文件字节往返、非法路由/id；无 `DATABASE_URL` 时整组跳过（CI 无 PG 可跑其余检查）。

### 7.3 客户端（`src/services/chat/sync.ts`，~280 行，db.ts 零改动）

设计原则：**IndexedDB 仍是唯一工作存储**，服务端是「同步仲裁者」而非数据主页；探活失败即整体停用，应用退化为纯本地模式（与改造前行为完全一致）——APK（`https://localhost` 源）与本地开发天然停用。

四个模块：

1. **探活**（`syncEnabled`）：`GET /data/healthz` 4s 超时，结果进程内缓存（页面生命周期内离线判定不翻转）。
2. **启动同步**（`syncWithServer` + 纯函数 `planSync`）：拉服务端较新/本地缺失 → 推本地较新/服务端缺失且未墓碑（**存量数据首次打开页面即自动迁移上传**）→ 墓碑清理走本地删除且绝不回推（防复活）。不阻塞界面，完成后 epoch 守卫刷新列表。
3. **写镜像**（`mirrorSession`/`mirrorDelete`/`mirrorReplace`）：本地保存成功后 2s 去抖推送（合并流式期间的密集保存，末次携带最新对象）；`pagehide`/`visibilitychange` 立即冲刷（移动端杀页不丢最后一轮）；删除先取消挂起镜像再写墓碑（防删后回魂）；导入/清空历史后整体对齐远端（服务端多余会话全部墓碑）。
4. **附件回源**（`loadFile`）：本地命中直接返回（零开销）；miss 且同步可用时拉取并回填 IndexedDB。三个原件消费点（`attachments.ts` 补传/超限检查、`useFileView.ts` 缩略图、`exportArchive.ts` ZIP 导出）全部切换到该入口。

store.ts 挂钩的六个路径：`initChat`（读路径，启动同步）、`persist`、`renameSession`（未加载分支）、`updateSessionSettings`（未加载分支）、`removeSessionData`、`replaceHistory`。

### 7.4 实施中修掉的 Bug（如实记录）

| Bug | 根因 | 修复 |
|---|---|---|
| 服务端测试「墓碑应出现」失败 | `/sync` 把过期清理与现存查询合成一条 `DELETE…RETURNING`——返回的是**被清除的行**而非现存墓碑 | 拆成先 DELETE（丢弃结果）再 SELECT |
| `readBody` 残留 `arguments[]` 引用 | 初版笔误 | 显式传 response；`Buffer[]` → `Uint8Array[]`（TS ArrayBufferLike 类型冲突） |
| 连接池 import 时构造即炸 | env 未就位 | 惰性 `getPool()` |
| `describe.skipIf is not a function` | Node 22.23 无此 API | 手动 if 守卫 |
| `node --test test/` 找不到模块 | 该版本不展开目录 | 显式指定文件 |
| 客户端测试 `document/window is not defined` | vitest 全局 node 环境 | `bindFlushListeners` 加环境守卫；timer 类型 `ReturnType<typeof setTimeout>` |
| oxlint `no-console`/`no-unused-vars` | 项目惯例 | `eslint-disable-next-line no-console`（同 db.ts）；mock 参数收敛 |

### 7.5 全量验证

| 层 | 结果 |
|---|---|
| 服务端集成测试（真 PG） | 8/8 |
| 客户端 | tsc 0 错 / oxlint 0 错 / **130 测试全绿**（122 + 新增 8）/ 生产构建成功 |
| 部署 | systemd active + enabled；`/data/healthz` ok；三挂载点共存（`/` 静态 200、`/api` 200、`/data` ok） |
| 端到端（curl 模拟双设备） | PUT → 索引可见 → 拉全文一致 → DELETE → 墓碑出现，全链路通过 |

### 7.6 代码回流状态

分支 **`server-persistence`** 已推 GitHub（commit 含 server/ 全部 + sync.ts + store.ts 挂钩 + 测试）。**待 PC 端 review 后 merge 进 `android-capacitor`**；merge 后服务器需 pull + 重建 + 重部署以对齐主干。

## 八、服务器侧产物清单（运维索引）

| 产物 | 位置 | 说明 |
|---|---|---|
| 静态站 | `/var/www/chat-demo` | dist 产物，www-data |
| API 网关配置 | `/etc/nginx/sites-available/chat-api`（+ sites-enabled 软链） | 127.0.0.1:9110 → api.deepseek.com |
| 网关凭证 | `/etc/nginx/deepseek-key.conf` | 600 root；**建议择机轮换**（见 5.5） |
| 持久化服务 | `/etc/systemd/system/chatdemo-server.service` | User=ubuntu，EnvironmentFile 引用下项 |
| 服务环境 | `/etc/chatdemo-server.env` | 600 root；PORT=9111 + DATABASE_URL（含 PG 密码） |
| 数据库 | PG14：角色 `chatdemo`，库 `chatdemo` / `chatdemo_test` | 仅 127.0.0.1 监听（既有约定） |
| serve 挂载 | `/` → /var/www/chat-demo；`/api` → 127.0.0.1:9110；`/data` → 127.0.0.1:9111 | 持久化，重启自愈 |
| 构建工具链 | `~/tools/node22`（Node 22.23.5 + corepack pnpm 11.9） | 系统 Node 20 未动 |
| 代码 | `~/projects/chat-demo`（分支 server-persistence） | remote 已切 SSH |
| 日志 | `/var/log/nginx/chat_api_access.log`、`chat_api_error.log` | **尚未配 logrotate**（见 9.1） |

更新流程（merge 后或日常改动的标准路径）：

```bash
cd ~/projects/chat-demo && git pull
PATH=~/tools/node22/bin:$PATH pnpm install && pnpm build
sudo rsync -a --delete dist/ /var/www/chat-demo/ && sudo chown -R www-data:www-data /var/www/chat-demo
# 服务端改动另需：cd server && pnpm build && sudo systemctl restart chatdemo-server
```

## 九、已知边界与未决事项（如实）

### 9.1 待办（按优先级）

1. **备份闭环（半天，唯一带义务性质）**：现状把「清浏览器缓存丢数据」换成了「单服务器盘坏丢数据」——v2A 的可靠性承诺必须靠 `pg_dump` cron + 经 tailnet rsync 到 racknerd 异地才能兑现；ZIP 导出降级为第三副本。网关日志的 logrotate 同步配置。
2. **PC 端 review + merge** `server-persistence` → `android-capacitor`，然后服务器对齐主干。
3. key 轮换（可选，见 5.5）。

### 9.2 设计边界（接受的取舍）

- 同一会话两设备**同时**编辑 → LWW 后写者胜（单用户几乎不会发生；消息树把多数分歧天然变成分支）。
- 同步失败静默降级为纯本地（console 留痕），下次打开自动补同步。
- 服务端附件无 GC（删会话不删远端文件；累积无害，将来一条 SQL 按引用清理）。
- `mirrorReplace` 全量推送在会话数极大时低效（个人规模多年内无虞）。
- 归档导入（ZIP）在多端并发下未定义先后语义（导入是罕见显式操作，可接受）。

### 9.3 后续优化梯队（2026-12-05 分析定稿，v3 PWA 已否决）

1. 备份闭环（上文）
2. **上下文工程**（1-1.5 周，维度 2 老 P0）：`toRequestMessages` 现状全量回传当前分支；三步法（计量→裁剪→预警），用回传 `usage.input_tokens`（含 cache 拆分）校准本地估算——零依赖且比引库准；裁剪保 `read_link` 配对块（既定设计）。
3. **模型切换 + v4-pro effort 三档**（2-3 天）：管道（`initial.model`）与类型（`ChatModel`）已在，`/api/models` 实测 effort low/high/max；档位语义是「问题结构」非「重要性」。
4. **服务端会话搜索**（1-2 天）：全库已在 PG，先 `ILIKE` 起步（中文 substring 匹配天然可用），进程内 MiniSearch 升级，Meilisearch 属"不需要"档。
5. 按触发再动：角色卡/预设（方向四）、v2B 引擎上移 → Telegram bot（grammY 放 racknerd）、多模型出海路由、RAG（机器上现成 postgres:16-alpine 镜像可容器化跑 pgvector）、dsh 前端嫁接（盯 05 号文档三触发条件）。

## 十、一句话总结

私部署三天走完：**静态站（v0）→ key 收口网关（v1）→ 会话持久化服务（v2A）**，架构上仍无一行多用户代码——tailnet 身份当认证、同源当传输、PG 当仲裁者；原路线图里最重的「树合并同步」被数据主场决策整体蒸发，而 `db.ts` 零改动证明了当初「存储触点收敛单文件」的先见。下一步从备份闭环开始，把可靠性承诺兑现。
