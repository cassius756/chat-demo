# 07 · 独立复核：完成度、暗账与下一步

> 2026-11-22 对当前 `android-capacitor` 分支 HEAD `bad759f` 的独立复核。方法为「全量静态阅读 + 可执行验证 + 上游 v0.1.3 对照」，验证命令与局限见第九节。本文不重复 [01](01-project-analysis.md)–[06](06-personal-use-and-telegram-visuals.md) 的架构叙述，只回答三个问题：**现在到底完成到什么程度？哪些账没还？下一步按什么优先级还？**
>
> 2026-11-22 更新：仓库级修复已落地（跨平台脚本、版本锁定、CI、VS Code、环境自检），详见 [08-local-toolchain.md](08-local-toolchain.md)。

---

## 一、结论摘要

1. **它已经不是「官方 demo 的 fork」，而是一个以 Android 为主要场景、本地优先、交互层深度定制的个人 DeepSeek 客户端。** 上游 v0.1.2 提供协议与渲染地基，基点之后 35 个本地提交（分支共 39 个）把它推向了「手机日常使用」的形态。
2. **工程质量在同类个人项目中明显偏高。** 严格 TS（0 错误）、0 lint、90 个单测全绿、构建确定性可复现、无 UI 组件库、协议层注释即文档；协议适配与消息树两块接近参考实现水准。
3. **但投入严重不对称。** 协议、视觉、纯函数测试很强；数据层编排、可访问性、CI/可复现、上游同步很弱。90 个测试恰好绕开了本 fork 改动最大、也最危险的 [store.ts](../src/services/chat/store.ts)（1142 行，0 测试）。
4. **最该先做的不是新功能。** 三件会真实伤害「个人长期使用」的事：**流式崩溃丢整轮正文、导出/导入静默丢失会话级设置、上游 v0.1.3 的超大图片修复没有合入**。
5. **未发现必现 P0。** 有一个协议级高风险点（孤儿 `read_link` 回传，取决于服务端是否强校验配对），需在真实 API 上验证；其余问题集中在数据耐久性、移动可达性与工程治理。

**终评：作为「个人长期工具」约 7/10；作为「可分发产品」约 5/10。**

---

## 二、事实基线（已实测）

| 项目 | 结果 |
| --- | --- |
| 仓库 / 分支 / 提交 | `origin` 指向个人 fork；分支 `android-capacitor`；分支共 39 commits（基点之后 35 个）；HEAD `bad759f`；`main` 停在上游基点 `429af5a`（v0.1.2） |
| 上游关系 | 与上游 merge-base = `429af5a`；本地**没有 `upstream` remote**，仓库里没有上游之后的提交 |
| 源码规模 | `src/` 下 179 个文件（含 CSS），TS/TSX 共 **15,747 行**；最大单文件 [store.ts](../src/services/chat/store.ts) 1142 行 |
| 测试 | 11 个测试文件、**90 个用例全通过**（vitest 5.1.1，622ms） |
| 类型 / Lint | `tsc -p tsconfig.json` exit 0；oxlint 100 条规则、143 文件、**0 warning / 0 error** |
| 构建 | rspack 生产构建成功（1.07s）；产物哈希可复现（重建后仍为 `main.39c7822a.js`） |
| 产物 | `dist/` 4.2MB；入口 JS 489KB + CSS 99KB；无 sourcemap；KaTeX 字体占大头；最大异步 chunk 458KB |
| Android | Capacitor 8 + AGP 8.13 + Gradle 8.14.3 + JDK 21；`targetSdk 36 / minSdk 24`；现成 debug APK 6.38MB，但文件名停在 `e1571f6`，比 HEAD 旧 8 个提交 |
| 文档 | `docs/01–06` 共 6 篇、约 50KB / 3 万字符，质量很高；但已有明确的状态漂移（见第七节） |

### 复现命令

```powershell
# 本机沙箱禁止子进程管道，pnpm 脚本会因 bash 建管道失败；直接调用二进制
node .\node_modules\vitest\vitest.mjs run --pool=threads
node .\node_modules\typescript\bin\tsc -p tsconfig.json
node .\node_modules\oxlint\dist\cli.js src rspack.config.ts
$env:NODE_ENV='production'; node .\node_modules\@rspack\cli\bin\rspack.js build -c rspack.config.ts

git log --oneline --all
git diff --stat origin/main...HEAD
git remote -v
```

> `--pool=threads` 仅用于绕开本机沙箱对 `fork` 工作进程的 `EPERM` 限制，不是项目配置问题。默认 `forks` 池在普通开发机上可正常运行。

---

## 三、三层结构与主链路

这个项目可以拆成三层，理解分层才能理解它的取舍：

- **L1 协议参考实现（继承自上游）**：Anthropic 兼容 Messages API 的消费者、SSE 状态机、内容块归约、Markdown/引用/搜索卡片渲染。这是「官方 demo」的本体。
- **L2 个人化加固（fork 增量）**：Vitest 测试、运行时 API 地址、会话级系统提示词/参数、用量统计、DB schema 框架、Android 壳、导入导出兼容。这是「从 demo 变成工具」的部分。
- **L3 视觉与交互层（fork 增量）**：Telegram 式动效、边缘手势、消息气泡/日期分隔/回底 FAB/顶栏揭示。这是「从工具变成愿意每天打开的东西」的部分。

主链路：

```text
draft(内存) ──prepareFiles──> toRequestMessages ──streamMessage(SSE)
     │                              │                    │
     │                              │              applyEvent(纯函数)
     │                              │                    │
     └── 附件 Blob → Files API      └── 历史树投影        ├─ rAF 合帧 → Zustand 内存
                                                          ├─ buildReplyView 投影 → UI
                                                          └─ 结束/隐藏/退出 → IndexedDB
```

**架构上最关键的一句话**：它是「**事件归约 + 视图投影 + 快照持久化**」，不是事件溯源。

- 流式事件 → 不可变 `ReplyBlock[]`（[reply.ts:72–137](../src/services/chat/reply.ts#L72-L137)）；
- `buildReplyView` 把块投影成「思考/搜索/阅读步骤 + 正文 + 来源」（[view.ts:183–355](../src/services/chat/view.ts#L183-L355)）；
- 持久化只存投影后的最终块，不存原始事件流（[types.ts:74–104](../src/services/chat/types.ts#L74-L104)）。

两个直接后果：**分支切换极便宜**（只是换选中的树路径），但**不可重放**——渲染逻辑升级后无法用旧事件重新生成视图，也无法审计「模型当时到底收到了什么」。对聊天客户端这是合理简化；对 agent 前端则不够，这与 [02](02-comparison-with-agent-projects.md) 的判断一致。

---

## 四、机制复核

### 4.1 协议适配：项目的皇冠，但有两个尖角

做得扎实的地方：

- **上下文白名单重建**：历史思考、搜索结果、引用全部不回传；只回传 `read_link` 的调用与结果，且**签名原样保留**（[reply.ts:222–283](../src/services/chat/reply.ts#L222-L283)）。这是服务端据此解密网页上下文的关键，很多第三方客户端会在这里丢签名。
- **安全拒绝按协议丢弃**已下发的思考与正文（[reply.ts:143–160](../src/services/chat/reply.ts#L143-L160)）。
- **续写条件严格**：仅 `stopped` 或 `done + max_tokens`，且排除 refusal、tool_use、服务端工具、模板文本（[reply.ts:172–190](../src/services/chat/reply.ts#L172-L190)）。
- **空 prefill 防拒**：没有非空白正文/思考就不追加 assistant（[reply.ts:328–340](../src/services/chat/reply.ts#L328-L340)）。

三个真实风险：

1. **孤儿 `read_link` 可能毒化分支**（⚠️ 待真实 API 验证）。用户在一轮「读链接」中途停止后，块里可能只有 `server_tool_use` 而没有 `web_fetch_tool_result`；`isUsableReply` 只要求有正文就判可用（[reply.ts:196–201](../src/services/chat/reply.ts#L196-L201)），而 `toAssistantParam` 只过滤「缺签名的结果」，**不检查调用/结果是否配对**（[reply.ts:264–277](../src/services/chat/reply.ts#L264-L277)）。若服务端按 Anthropic 语义强校验配对，该分支此后每次发送都会 400，只能靠「重新生成」换版本自救。
2. **prefill 不等于展示文本**：`thinking` 关闭时续写含思考的回复，第二段正文前会被注入 `\n\n`（[reply.ts:246–258](../src/services/chat/reply.ts#L246-L258)），服务端看到的「前缀」和用户看到的内容并不一致。
3. **空 user 内容**：当前提问若只有「导入的、本地无原件」的附件，`toUserParam` 会生成 `content: ''`（[reply.ts:204–212](../src/services/chat/reply.ts#L204-L212)）；历史轮次有护栏，本轮没有。编辑这类消息后发送可能直接 400。

### 4.2 消息树：干净的不变量，缺一道角色校验

- 树用 `parentId + selectedChildId + rootMessageId` 表达，`getVisibleMessages` 沿选中链线性化（[branches.ts:18–35](../src/services/chat/branches.ts#L18-L35)）。
- `appendBranch` 在父节点下新增分支、改选新分支，旧分支原样保留（[branches.ts:77–101](../src/services/chat/branches.ts#L77-L101)）。
- `buildMessageVersions` 在版本数组未变时复用旧对象，流式更新不会重绘全部历史（[branches.ts:39–74](../src/services/chat/branches.ts#L39-L74)）——这是 UI 性能的关键细节。

问题在于：**`appendBranch` 不校验角色交替**。导入器允许 `current_message_id` 指向 USER 叶子（[toLocal.ts:262–270](../src/services/chat/history/toLocal.ts#L262-L270)），此后在该会话发消息就会产生 `USER → USER → ASSISTANT` 的树。请求层因为只配对「提问 + 回答」，暂时不会把两条 user 发给模型；但**导出后再导入会被 `buildTree` 的「父子角色必须相反」校验拒绝**（[toLocal.ts:244–249](../src/services/chat/history/toLocal.ts#L244-L249)）——这份备份从此无法回导。属于少见但真实的数据自锁路径。

### 4.3 持久化与竞态：设计有章法，但有三个洞

设计层面值得肯定：三级结构（列表摘要 → LRU 5 的详情缓存 → IndexedDB）、`historyEpoch` 纪元、`waitForIdle`、删除任务集合、保存失败重试横幅，都是认真处理竞态的产物（[store.ts:108–219](../src/services/chat/store.ts#L108-L219)、[store.ts:370–386](../src/services/chat/store.ts#L370-L386)）。

三个洞：

1. **流式崩溃丢整轮正文**（P1）。流开始时只持久化了「空的 pending 回复」（[store.ts:1034](../src/services/chat/store.ts#L1034)），之后正文只在 rAF 内存中更新，直到 `finally` 才落盘（[store.ts:1130–1141](../src/services/chat/store.ts#L1130-L1141)）。`visibilitychange/pagehide` 是尽力而为（[store.ts:228–254](../src/services/chat/store.ts#L228-L254)），进程被杀/断电无法保证。对一个把 IndexedDB 当唯一副本的本地应用，这不是边缘场景。
2. **单写者假设**（P2）。没有 `BroadcastChannel`/`storage` 协调，两个标签页各自持有 `sessions/sessionCache`，`saveSession` 无条件覆盖（[db.ts:205–223](../src/services/chat/db.ts#L205-L223)）；两个标签同时导入还会共用同一暂存区。
3. **导入替换与在途保存的边界**（P2 风险）。`persist` 只检查 `deletingSessions`，不检查 `importingHistory`（[store.ts:182–219](../src/services/chat/store.ts#L182-L219)）；`replaceHistory` 只等 `streaming` 清空，不等已发出的 `saveSession` 事务（[store.ts:392–441](../src/services/chat/store.ts#L392-L441)）。目前靠 IndexedDB 事务创建顺序兜底，但旧会话理论上可能在 `commitStaging` 之后写回，留下「幽灵摘要」。

另外是**写放大**：每轮发送至少 3 次整会话写入（入列、附件就绪、结束），设置/重命名/切版本各 1 次，每次都是完整 `messages` 的 structured clone。个人规模能扛，但这决定了未来长会话的天花板。

### 4.4 附件：自愈机制聪明，但只修「file_id 失效」这一类错

- 上传队列 3 并发、同 id 复用、purpose 按类型选择（图片不带、PDF/Word/PPT 走版面解析、其余 `user_data`）（[attachments.ts:29–37](../src/services/attachments.ts#L29-L37)、[attachments.ts:101–206](../src/services/attachments.ts#L101-L206)）。
- file_id 失效自愈：清 serverId → 取消旧任务 → 读本地 Blob 重传；退避 1s/2s、最多 2 次；报错里点名了就只重置被点名的附件（[store.ts:943–981](../src/services/chat/store.ts#L943-L981)、[store.ts:1099–1110](../src/services/chat/store.ts#L1099-L1110)）。这在 demo 级项目里少见。

两个结构性问题：

1. **远端文件永不删除**（P2）。`deleteFile` 是死代码（[client.ts:131–136](../src/services/api/client.ts#L131-L136)），删会话也不删远端；配额 400 时只 toast 教用户去官网删。长期使用 + 大量图片，撞文件数/存储上限是必然。
2. **没有合入上游 v0.1.3 的「大图长边 4096 缩放」修复**（P1）。上游 `474629c` 新增 `src/utils/resizeUploadImage.ts`，上传前把长边 >4096px 的图片缩放，并在复用旧 file_id 前检查（`checkImageFileIds` + `imageSizeChecked`）；本 fork 仍直接 `form.append('file', file)`（[client.ts:110–128](../src/services/api/client.ts#L110-L128)）。对以 Android 照片为主要输入的移动端，这是直接影响可用性的缺失。

### 4.5 历史导入导出：地基很好，但「保真」和「可诊断」不足

做得好的地方：

- 兼容 `export_format_version: 3` 的官方格式，自写 ZIP32 读写（CRC、路径防穿越、NFC、STORE/DEFLATE）。
- 导入走「暂存区 → 全部校验 → 单事务替换」，失败保留原数据（[db.ts:365–400](../src/services/chat/db.ts#L365-L400)、[store.ts:392–441](../src/services/chat/store.ts#L392-L441)）。
- schema 校验「容器严格、片段宽容」，单个未知片段不会毁掉整份归档（[schema.ts:188–220](../src/services/chat/history/schema.ts#L188-L220)）。

关键缺陷：

1. **会话级设置不进归档**（P1）。`SessionFile` 没有对应字段（[format.ts:28–38](../src/services/chat/history/format.ts#L28-L38)），`toLocalSession` 构造会话时只写 id/title/时间/树（[toLocal.ts:274–282](../src/services/chat/history/toLocal.ts#L274-L282)）。系统提示词、`maxOutputTokens`、会话级 thinking/search 覆盖在「导出 → 导入」后全部丢失；尤其 `max_tokens` 从有限变无限，会静默改变成本与输出行为。这是格式兼容与本地完整性的冲突，需要显式决策，而不是静默丢失。
2. **错误原因被吞**（P2）。归档有「版本过新/内容不完整/分支损坏」等细分错误（[zh.ts:82–83](../src/i18n/zh.ts#L82-L83)），但导入的 catch 不读 error，统一显示「文件格式错误或旧版 ZIP」（[SettingsDialog.tsx:461–462](../src/components/settings/SettingsDialog.tsx#L461-L462)），用户无法区分 CRC 失败、缺条目还是版本不兼容。
3. **往返测试有「自证」成分**（P3）。[roundtrip.test.ts:111–114](../src/services/chat/history/roundtrip.test.ts#L111-L114) 的注释说「toLocalSession 内部走 schema 校验」，实际是直接调用 `toLocalSession(exported)`，没有经过 `readSessionFile` 校验——这条测试证明不了「导出物可被重新导入」。
4. **缺图归档仍会原子覆盖本地原件**（P2，属设计后果）。README 已说明导入会替换全部附件，但用户很难预期「结构完整、图片缺失」的备份会永久覆盖本地仅存的图片。建议导入前做一次「缺图数量/大小」预检，或在确认框里显式提示。

### 4.6 渲染与交互：动效层领先，交互层落后

性能设计有明确章法：

- rAF 合帧 + 页面隐藏时逐事件直刷（[store.ts:1073–1080](../src/services/chat/store.ts#L1073-L1080)）；
- Markdown 按「上次渲染耗时 ×2」节流，上限 2s（[useThrottleMarkdownRender.ts:20–43](../src/components/markdown/useThrottleMarkdownRender.ts#L20-L43)）；
- `AssistantMessage`/`Markdown`/各 phrasing 节点普遍 `memo`；
- 引用来源数组专门做了引用稳定性处理，避免流式文本绕过节流（[useReplyView.ts:18–31](../src/components/messages/useReplyView.ts#L18-L31)）。

但代价是：

- **没有虚拟滚动**，每次进入会话同步解析全部历史 Markdown；500 条消息会形成一段长任务。
- **流式每帧会让 App → SessionView → MessageList 整棵树重渲染**，每帧重算 `getVisibleMessages`、`buildMessageVersions`、每条消息的 `groupPosition`；`dateLabel` 在英文下每次渲染新建 `Intl.DateTimeFormat`（[MessageList.tsx:59–78](../src/components/messages/MessageList.tsx#L59-L78)）。
- 单条超长消息每个换行产出 `<span>+<br>`，DOM 线性膨胀（[MarkdownAstRenderer.tsx:149–156](../src/components/markdown/MarkdownAstRenderer.tsx#L149-L156)）。

**最刺眼的移动端问题**：消息操作区默认 `opacity: 0`，只在 `:hover`/`:focus-within` 显形（[AssistantMessage.module.css:6–9](../src/components/messages/AssistantMessage.module.css#L6-L9)、[AssistantMessage.module.css:97–107](../src/components/messages/AssistantMessage.module.css#L97-L107)），只有最后一条靠 `alwaysShow` 可见。**在触屏上，旧消息的复制/朗读/重新生成没有可见入口；草稿附件的删除按钮同样只在 hover 时显形**（[ChatInput.module.css:61–63](../src/components/chatInput/ChatInput.module.css#L61-L63)、[ChatInput.module.css:138–157](../src/components/chatInput/ChatInput.module.css#L138-L157)）。这是桌面 hover 语义泄漏到移动端，不是「Telegram 式」；Telegram 的做法是长按操作单/常显溢出菜单。

可访问性同样是结构性欠账：`Modal` 只有 `role="dialog"` 和 `aria-modal`，没有 focus trap、初始焦点、焦点恢复、背景 `inert`（[Modal.tsx:72–102](../src/components/base/Modal.tsx#L72-L102)）；`Menu/Select` 声明了 `role` 却没有键盘方向键/roving focus；搜索行、折叠标题、会话项大量是 `div onClick`；流式正文没有 `aria-live`。这些在「个人使用」下优先级可以低，但 focus 管理同时影响滚动跳动和键盘体验，不完全是无障碍专属。

### 4.7 Android 与工程化：壳很干净，发布与可复现性不足

Android 侧做对了几件关键事：

- `allowBackup="false"`，避免聊天记录与 API Key 进云备份（[AndroidManifest.xml:5–6](../android/app/src/main/AndroidManifest.xml#L5-L6)）；
- `androidScheme: 'https'` 保住安全上下文（IndexedDB / getUserMedia / clipboard）（[capacitor.config.ts:7–13](../capacitor.config.ts#L7-L13)）；
- 权限最小化：INTERNET + RECORD_AUDIO + MODIFY_AUDIO_SETTINGS（后者是 Capacitor WebView 麦克风权限链的硬要求）；
- 返回键链：遮盖层 → 侧栏 → 退出（[native.ts:5–24](../src/app/native.ts#L5-L24)）；
- `adjustResize` + visualViewport 的软键盘方案在真机记录里验证过。

不足：

- **可复现性**：`gradle.properties` 硬编码了作者机器的 JDK 路径（[gradle.properties:25](../android/gradle.properties#L25)），`package.json` 的 `android:apk` 也硬编码同一路径（[package.json:16](../package.json#L16)）；`build` 脚本用 `rm -rf` + `NODE_ENV=` 前缀，依赖机器级 `script-shell=bash`（[04](04-android-packaging.md#L34) 也承认了这一点）。换一台 Windows 机器，`pnpm build` 直接失败。
- **发布形态**：release `minifyEnabled false`、无签名配置、`versionName "1.0"` 与 `package.json 0.1.2` 不一致；`apk/` 里是 8 个提交前的 debug 包。个人 sideload 可接受，一旦分发就是不合格。
- **CI 形同虚设**：唯一的 workflow 只在 `main` 上触发（[pages.yml:4–5](../.github/workflows/pages.yml#L4-L5)），只做 type/lint/build，**没有 `pnpm test`**（[pages.yml:40–44](../.github/workflows/pages.yml#L40-L44)）；而所有开发都在 `android-capacitor` 上。也就是说，90 个测试从未被 CI 执行过。

---

## 五、质量评分

| 维度 | 判断 | 依据 |
| --- | --- | --- |
| 协议与领域建模 | **9 / 10** | 白名单上下文、签名保留、refusal/续写/空 prefill 都精确；少量配对与超时缺口 |
| 状态机与竞态 | **8 / 10** | epoch、waitForIdle、删除集合、LRU 保护有成体系的设计；单写者假设未破 |
| 数据持久化与恢复 | **6 / 10** | 暂存原子替换很好；崩溃丢正文、归档丢设置、无多标签协调 |
| 渲染性能 | **6.5 / 10** | rAF/节流/memo 到位；无虚拟化、每帧全树重算、超长单条线性膨胀 |
| 移动交互 | **6 / 10** | 手势/动效/键盘方案好；hover-only 操作与 a11y 是硬伤 |
| 可访问性 | **3 / 10** | 无 focus trap、无 roving、无 live region、div 点击不可键盘 |
| 测试有效性 | **5 / 10** | 90 用例全在纯函数层；`store/UI/api client` 0 覆盖，`db` 只测 `pendingMigrations`；node 环境无 IndexedDB |
| 构建 / 可复现 / CI | **4.5 / 10** | 构建本身干净；脚本不跨平台、硬编码 JDK 路径、CI 不跑测试且盯错分支 |
| 安全与隐私 | **5.5 / 10** | 链接白名单、Markdown 不执行 HTML、allowBackup=false；Key 明文、无 CSP、Mermaid innerHTML、http origin 放行 |
| 文档与知识资产 | **7.5 / 10** | 01–06 质量罕见；但 README 未更新、状态表过期、文档与代码有硬偏差 |

**综合：作为「个人长期工具」约 7/10；作为「可分发产品」约 5/10。**

最值得说的一点是**投入不对称**：项目把大量精力投在了「可见、可炫、可证明」的地方（协议注释、动效曲线、纯函数测试、Android 打包实录），却把「不性感但决定生死」的地方留了洞（崩溃恢复、归档保真、CI、可访问性、可复现）。这不是能力问题，是**注意力分配**问题。

---

## 六、缺陷清单

### P1：建议在下一轮迭代内处理

| # | 问题 | 证据 | 后果 | 建议 |
| --- | --- | --- | --- | --- |
| 1 | 流式崩溃/强杀丢失整轮正文 | 流开始只写空回复（[store.ts:1034](../src/services/chat/store.ts#L1034)），结束才落盘（[store.ts:1130–1141](../src/services/chat/store.ts#L1130-L1141)） | 5 分钟的思考与回答，进程一死全没 | 流式期间每 1.5–2s 防抖整会话落盘，或写「流检查点」小记录；`stop`/`pagehide` 强制 flush |
| 2 | 导出/导入丢会话级设置 | 归档无字段（[format.ts:28–38](../src/services/chat/history/format.ts#L28-L38)）；导入不写回（[toLocal.ts:274–282](../src/services/chat/history/toLocal.ts#L274-L282)） | 系统提示词、max_tokens、会话级开关静默消失，行为改变 | 归档加可选 `session_settings`（v4 或向后兼容扩展）；或在导入确认中明确提示「设置不会恢复」 |
| 3 | 未合入上游大图修复 | 上游 v0.1.3 `474629c`：长边 >4096 缩放 + 旧 file_id 检查；本 fork 直接上传（[client.ts:110–128](../src/services/api/client.ts#L110-L128)） | Android 相机大图在 Files API 侧被拒或超限，聊天请求失败 | 移植 `resizeUploadImage` + `checkImageFileIds` + `imageSizeChecked`，补测试 |
| 4 | 孤儿 `read_link` 可能使分支永久 400 | 只过滤缺签名结果，不校验配对（[reply.ts:264–277](../src/services/chat/reply.ts#L264-L277)） | 中断阅读后该分支后续每次请求都可能失败 | 上下文投影时只发送成对且签名有效的 call/result；不成对则两者都丢；`isUsableReply` 同步加约束 |
| 5 | 触屏上消息操作/附件删除不可发现 | hover-only（[AssistantMessage.module.css:97–107](../src/components/messages/AssistantMessage.module.css#L97-L107)、[ChatInput.module.css:138–157](../src/components/chatInput/ChatInput.module.css#L138-L157)） | 旧回复的复制/朗读/重新生成、待发附件的删除都没有可见入口，还容易误触不可见按钮 | `@media (hover: none)` 常显；或长按弹出操作单（更 Telegram） |
| 6 | 测试安全网绕开最危险的代码 | 90 用例集中在 reply/branches/history；`store.ts` 0 测试、`db.ts` 只测纯函数、无 fake-indexeddb | 数据层重构/新功能没有回归保护 | 引入 `fake-indexeddb`，给 store 写集成测试：发送→落盘→重载、导入替换、删除、并发保存；CI 跑 |
| 7 | CI 不跑测试且只盯 main | [pages.yml:4–5](../.github/workflows/pages.yml#L4-L5)、[pages.yml:40–44](../.github/workflows/pages.yml#L40-L44) | 测试从未在 CI 执行；开发分支无门禁 | 新增 `ci.yml`（所有分支：type/lint/test/build），Pages 保持 main |

### P2：下一次迭代或按需

| # | 问题 | 证据 | 后果 |
| --- | --- | --- | --- |
| 8 | 断流「伪成功」 | `interrupted` 空文案（[client.ts:193](../src/services/api/client.ts#L193)）→ `describeReply` 返回 null（[describe.ts:43–45](../src/services/chat/describe.ts#L43-L45)）；有 `message_delta` 时直接判 done（[store.ts:1111–1113](../src/services/chat/store.ts#L1111-L1113)） | 用户看到半截回答，误以为完整 |
| 9 | 零超时 | `request` 无 timeout、SSE 无首字节/空闲看门狗（[client.ts:74–88](../src/services/api/client.ts#L74-L88)） | 半死连接会永久 pending/streaming，只能手动停止 |
| 10 | 导入 USER 叶子 → USER→USER | `appendBranch` 无角色校验（[branches.ts:77–101](../src/services/chat/branches.ts#L77-L101)）；导入允许 current 为 USER（[toLocal.ts:262–270](../src/services/chat/history/toLocal.ts#L262-L270)） | 该会话导出后无法回导；请求语义也可能异常 |
| 11 | 单写者假设 | 无 BroadcastChannel/storage；`saveSession` 无条件覆盖（[db.ts:205–223](../src/services/chat/db.ts#L205-L223)） | 多标签/多设备互相覆盖、导入互相清空暂存 |
| 12 | 导入替换不等在途保存 | `persist` 不检查 `importingHistory`（[store.ts:182–219](../src/services/chat/store.ts#L182-L219)）；`waitForIdle` 只看 streaming（[store.ts:370–386](../src/services/chat/store.ts#L370-L386)） | 极端时序下旧会话可能写回，留下幽灵摘要 |
| 13 | 空 user 内容 | 本轮提问附件全无 serverId 时 `content:''`（[reply.ts:204–212](../src/services/chat/reply.ts#L204-L212)、[reply.ts:319–322](../src/services/chat/reply.ts#L319-L322)） | 请求 400；编辑导入消息时可能遇到 |
| 14 | 远端文件零清理 + 上传任务泄漏 | `deleteFile` 死代码（[client.ts:131–136](../src/services/api/client.ts#L131-L136)）；`useUploads.tasks` 发送后不清（[attachments.ts:167–206](../src/services/attachments.ts#L167-L206)） | Files API 配额迟早撞顶；长会话内存缓慢增长 |
| 15 | a11y 结构性缺失 | Modal 无 focus trap（[Modal.tsx:72–102](../src/components/base/Modal.tsx#L72-L102)）；菜单无键盘；搜索行/标题是 div 点击 | 键盘/读屏不可用；焦点穿到背景，移动端滚动也会跳 |
| 16 | CSS 类型实际失效 | 全局 `Record<string,string>`（[env.d.ts:1–4](../src/env.d.ts#L1-L4)）；[MessageList.module.css.d.ts:1–6](../src/components/messages/MessageList.module.css.d.ts#L1-L6) 只列 3 个类而代码用 6 个，`tsc` 仍通过 | CSS Modules 没有类型安全，重构时全靠人工 |
| 17 | 可复现性 | 硬编码 JDK（[gradle.properties:25](../android/gradle.properties#L25)、[package.json:16](../package.json#L16)）；Unix-only 脚本；无 `engines`/`packageManager` | 换机/换人构建失败；CI 与本地 pnpm 版本不一致（CI 12.6 / 本地 11.9） |
| 18 | 安全加固未做 | 无 CSP；Key 明文 localStorage（[settings.ts:25](../src/services/settings.ts#L25)）；Mermaid `dangerouslySetInnerHTML`（[MermaidDiagram.tsx:91](../src/components/markdown/MermaidDiagram.tsx#L91)）；`normalizeApiOrigin` 放行 http | 模型输出/依赖链一旦有注入面，Key 直接暴露；http 网关明文传 Key |
| 19 | 文档漂移 | 根 README 仍指向上游在线地址（[根 README.md:7](../README.md#L7)）；docs 说分支顶端 `e1571f6`（[docs/README.md:34](README.md#L34)），实际 `bad759f`；06 仍列「浮动日期胶囊」（[06:81](06-personal-use-and-telegram-visuals.md#L81)），但 HEAD 已删除 | 新读者被误导；文档作为「第二事实源」逐渐失效 |

### P3：技术债与打磨

- **启动即预热 KaTeX**（[main.tsx:26](../src/main.tsx#L26)）：与 `ensureKatex` 的按需加载设计相悖，冷启动多下载一份 JS+CSS。
- **写放大 / 用量统计**：`loadUsageStats` 全表扫描所有消息（[db.ts:163–203](../src/services/chat/db.ts#L163-L203)）；续写会覆盖 `usage`，导致统计少计。
- **草稿设置与输入框不一致**：主页面板写 draft，输入框读全局，发送时却应用 draft（[SessionSettingsPanel.tsx:82](../src/components/session/SessionSettingsPanel.tsx#L82)、[ChatInput.tsx:59–75](../src/components/chatInput/ChatInput.tsx#L59-L75)、[store.ts:614–616](../src/services/chat/store.ts#L614-L616)）。
- **z-index 无统一刻度**：Menu 900 < Modal 1000，弹窗内开菜单会被盖。
- **测试自证**：roundtrip 绕过 schema；`db.test` 只测 `pendingMigrations`。
- **过期 APK**：`apk/ChatDemo-e1571f6-debug.apk` 比 HEAD 旧 8 个提交，容易被误装。
- **迁移框架是空壳**：`MIGRATIONS = {}`（[db.ts:80–86](../src/services/chat/db.ts#L80-L86)），`DB_VERSION 11` 自上游未变；说「schema 迁移框架」可以，但没有任何实际迁移被验证过。

---

## 七、与文档、上游的对照

### 7.1 文档资产的价值

[01](01-project-analysis.md)–[06](06-personal-use-and-telegram-visuals.md) 的质量在个人项目里罕见：有定位分析、竞品对照、路线图、Android 实录、战略判断、视觉演化史，甚至记录了 CDP 测试方法学与「探针伪影」这种硬经验。这份文档本身就是项目最重要的资产之一。

### 7.2 已发现的漂移

1. **分支状态过期**：[docs/README.md:34](README.md#L34) 写顶端 `e1571f6`，实际 HEAD 是 `bad759f`；[06:81](06-personal-use-and-telegram-visuals.md#L81) 仍把「浮动日期胶囊」列为已完成效果，而 HEAD 的提交信息正是 “remove floating date pill”。
2. **「P0 五项全部落地」在字面上成立、在意图上打折**：测试数 90 是真的，但覆盖集中在纯函数；`store.ts`（本 fork 改动最大处）零测试。schema 框架存在，但注册表为空、没有迁移测试。`allowBackup` 与 `storage.persist` 解决了「被系统清掉」，没解决「崩溃丢正文」。
3. **README 完全没跟上 fork**：仍是上游文案，指向 `deepseek-ai.github.io` 和上游 Releases（[根 README.md:7](../README.md#L7)），没有 Android、没有会话设置、没有用量统计、没有测试命令。新读者无法从这个仓库复现作者口中的「个人长期使用」形态。

### 7.3 上游 v0.1.3 与分叉成本

- 本地 `origin` 指向个人 fork，**没有 upstream remote**；本地仓库里根本没有上游 v0.1.3 的提交。
- 上游在 2026-11-20 发布 v0.1.3（`8ad7b56`），核心是 `474629c`「修复超大图片导致聊天请求失败」：
  - 新增 `src/utils/resizeUploadImage.ts`（长边 4096px 缩放，JPEG/WebP 优先沿用原格式）；
  - 上传前对图片调用 `resizeUploadImage`；
  - 新增 `checkImageFileIds` + `imageSizeChecked`，复用旧 file_id 前检查本地原件。
- 本 fork 恰好在 v0.1.2 基点分叉，**这个修复一点没进来**，而 fork 的主要使用场景正是手机拍照上传。
- fork 的 35 个本地提交、167 个文件、约 7k 行改动大量集中在 `store.ts`、`attachments.ts`、CSS，未来合并只会更难。现在不做上游同步，以后就是「两个项目」。

### 7.4 README 与 CI 的治理缺口

- 唯一 workflow 是 GitHub Pages 部署，只在 `main` 触发，且只做 type/lint/build；`android-capacitor` 上的所有开发没有 CI。
- 没有 PR 模板、没有 CHANGELOG、没有版本策略（`package.json 0.1.2`、Android `versionName 1.0`、APK 名带 commit）。
- 这些不是「个人项目必须做」的事；但如果文档继续以「产品」口吻写路线图，治理就会成为叙事与事实之间最大的裂缝。

---

## 八、战略判断

[05](05-strategy-chat-client-vs-agent.md) 的判断基本成立：不做 agent、不与厂商运行时正面竞争、把资产沉淀为「agent 前端」。落到这个 fork，补三句。

### 8.1 「个人使用」把数据可靠性的优先级**提高**了，不是降低

商业产品可以把历史放在服务端，本地只是缓存；这个项目的 IndexedDB 是**唯一副本**。偏偏在这个前提下，出现的是「崩溃丢整轮正文」「导出丢会话设置」「缺图归档覆盖原件」这类问题。对一个准备用几年的工具，**备份/恢复路径的保真度**比角色卡、同步、插件都更靠前。

### 8.2 项目被五个未言明的假设支撑

- **单写者假设**：一个标签页、一台设备。个人使用暂时成立，一旦多端就是硬伤。
- **快照假设**：只存结果，不存过程。聊天够用；一旦想要「重放/审计/换渲染器」就得重做。
- **协议最大化假设**：精确适配一份封闭协议。护城河也是单点依赖——上游 API 一改（stop_reason、usage 字段、工具配对规则），客户端可能从「精确」变成「脆弱」。
- **视觉优先假设**：动效/手势/细节先行。方向没错，但交互可达性没跟上，移动端核心操作反而不可见。
- **服务端智能假设**：所有智能在服务端。这决定了它永远不该做 agent runtime，也决定了它的差异化只能来自「消费体验 + 本地数据 + 移动形态」。

### 8.3 下一步按 ROI 排序

**现在就做（1–2 天量级）**

1. 流式期间周期性落盘 + `stop` 强制保存；顺手修正 `settleInterrupted` 的时间戳。
2. 合入上游 v0.1.3 的图片缩放（`resizeUploadImage` + `checkImageFileIds`），补一个 4096 边界的单测。
3. 归档补 `session_settings`（可选字段），或至少导入确认里明示「设置不恢复」；同时修 `appendBranch` 的角色校验。
4. 上下文投影加「call/result 配对」约束；给 `interrupted` 一个可见错误提示，而不是静默 null。

**下一个迭代（1–2 周量级）**

5. 建 `ci.yml`：所有分支跑 type/lint/test/build；给 store 加 fake-indexeddb 集成测试（发送→重载、导入替换、删除、保存失败重试）。
6. 触屏操作常显/长按操作单；Modal focus trap + `inert` + 焦点恢复；流式正文 `aria-live="polite"`。
7. 可复现性：`engines` + `packageManager`；用 Node 脚本替代 `rm -rf`/`NODE_ENV=`；JDK 路径移出仓库（`local.properties`/env）；在 README 写清构建前提。
8. 上游同步仪式：加 `upstream` remote，建 `docs/upstream-sync.md` 记录基点 SHA 与已移植补丁；每次上游 release 做一次 diff 盘点。

**再往后（按需，不要提前做）**

9. 会话内搜索、快捷键、PWA/离线、模型切换、上下文裁剪——这些是 [03](03-development-roadmap.md) 的 P1，仍然成立，但排在上面的「保命项」之后。
10. 虚拟滚动：先用 React Profiler 量 500 条会话的首屏与流式帧时间；如果确实卡，再引入，且要处理流式末条、滚动锚定、分支切换三个难点。
11. 多标签协调：BroadcastChannel + 会话级版本号；如果未来做同步，先做「单写者 + 冲突 = 新分支」，不要直接上 CRDT。

**明确不要做**

- 在协议不开放客户端工具的前提下做本地 agent loop（[05](05-strategy-chat-client-vs-agent.md) 已论证）；
- 重建颜色主题系统（已被两次否定）；
- 在没有数据可靠性之前做角色卡/同步/插件市场；
- 为了「像 Telegram」继续加动效而不管触屏可达性。

### 8.4 何时重新评估

- 上游开放客户端 `tool_use`：agent 前端期权兑现，重估本项目与 dsh 的关系；
- 开始多设备使用：先补单写者/同步模型，再谈功能；
- 准备分发：先补签名、版本策略、CSP、README/CI，再谈产品化。

---

## 九、验证方法与局限

### 已实测

- 仓库/分支/上游基线（git + GitHub API）；
- 源码行数、90 个测试（`--pool=threads`）、`tsc`、`oxlint`、生产构建与产物哈希；
- `dist` 与 Android assets 一致性、APK 时间与体积；
- i18n 键对齐（207/207）；
- 关键 CSS/TS 行为：hover-only 操作、CSS 类型失效、空迁移注册表、缓存/落盘调用点。

### 未实测（需真实环境确认）

- 真实 DeepSeek API 行为：孤儿 `read_link` 是否必 400、`document` 在扩展模式下是否可用、SSE 超时/断流的具体形态；
- Android 真机：本轮未连接设备，触屏可达性、键盘、WebView 外链、SoC 上的流式帧率均未复测；
- 对比度数值来自 token 色值估算，未做像素采样；
- 性能结论来自代码路径分析，未做 React Profiler / 长会话实测。

### 证据等级

- **✅ 已实测**：本次命令或 git 事实可直接复现；
- **📖 代码可证**：由当前源码路径与类型可确定；
- **⚠️ 待验证**：依赖服务端行为、真机或性能采样，本文只作为风险提示。

---

## 十、一页结论

- **定位成立**：服务端智能 + 客户端存储 + 移动形态，是官方刻意留白的生态位；这个 fork 的方向与之一致。
- **工程有真功夫**：协议精确、分支模型干净、竞态治理成体系、动效克制；在个人项目里属于上乘。
- **账在别处**：数据耐久性、归档保真、触屏可达性、可访问性、CI/可复现、上游同步。它们不酷，但决定「能不能安心用三年」。
- **下一步只做三件也够**：崩溃不丢正文、归档不丢设置、合入上游大图修复。做完再谈角色卡与同步。

> 如果只记住一句：**这个项目的上限由协议与视觉决定，下限由「崩溃后数据还在不在」决定。先把下限抬起来。**

---

## 十一、实施状态（2026-11-22）

本文 P1 #1–#5 已在同一工作区实施，P1 #7 由 `5791b1a` 完成，P1 #6 部分完成（新增 store 发送编排测试；fake-indexeddb/多标签/导入事务仍待补）。实施细节、验证结果与剩余风险见 [09-data-layer-p1.md](09-data-layer-p1.md)。测试总数由 90 增至 101。另：Android App 内导出因 WebView 不支持 blob 下载而不可用，已追加原生分享桥修复，见 09 第八节。
