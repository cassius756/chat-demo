# 09 · 数据层 P1 实施记录（2026-11-22）

> 承接 [07-independent-review.md](07-independent-review.md) 的 P1 清单与 [08-local-toolchain.md](08-local-toolchain.md) 的工具链修复。08 完成的是构建/打包/CI；本文记录 **07 中数据可靠性与交互层的 P1**（#1–#5）、测试补强（#6，部分）以及最终验证。本轮改动已提交到 `android-capacitor`。

---

## 一、实施结论

| 07 P1 | 状态 | 结果 |
| --- | --- | --- |
| #1 流式崩溃丢整轮正文 | ✅ 已实施 | 流式期间每 2s 落盘；替换历史/删除会话前等待在途保存 |
| #2 导出/导入丢会话级设置 | ✅ 已实施 | 归档新增可选 `session_settings`，v3 向后兼容 |
| #3 未合入上游 v0.1.3 大图修复 | ✅ 已实施 | 移植长边 4096 缩放 + 旧 `file_id` 检查 |
| #4 孤儿 `read_link` 破坏配对 | ✅ 已实施 | 只回传成对且签名有效的调用/结果 |
| #5 触屏操作不可见 | ✅ 已实施 | `hover: none` 下常显消息操作与附件删除 |
| #6 测试安全网绕开 store | ◐ 部分 | 新增 store 发送编排测试；fake-indexeddb/多标签/导入事务仍待补 |
| #7 CI 不跑测试 | ✅ 已由 `5791b1a` 完成 | 全分支 `type/lint/test/build`；本轮未改 |

验证结果：`tsc` 0 错误、**101 个测试全部通过**（14 个文件）、oxlint **0/0**（154 文件）、生产构建成功（约 1.4s）。真实 API 与真机仍受环境限制，见第五节。

---

## 二、流式耐久性（#1）

### 2.1 周期性落盘

[store.ts](../src/services/chat/store.ts) 新增 `STREAM_PERSIST_INTERVAL = 2000`。流式循环里每收到一个事件就检查距上次落盘的时间：

```ts
const now = Date.now()
reply = applyEvent(reply, event, now, blockIndexes)
if (now - lastPersistAt >= STREAM_PERSIST_INTERVAL) {
  lastPersistAt = now
  persist(sessionId)
}
```

- rAF 仍然只负责界面刷新，不承担持久化；
- 进程被杀/断电时，最多丢失 2 秒窗口内的正文，而不是整轮回复；
- 页面隐藏时原有的逐事件 `flush` 与 `visibilitychange/pagehide` 落盘保持不变。

**代价**：长会话每 2 秒写一次完整 `messages`，写放大比原先（只在开始/结束写）高。当前个人规模可接受；若未来单会话达到数 MB，建议改为「流检查点」小记录（按回复 ID 单独存增量），本轮未做。

### 2.2 在途保存可等待

新增 `saveTasks: Set<Promise<void>>` 与 `waitForSaves()`。`persist` 把 `db.saveSession` 的 Promise 登记进去，`finally` 清理。两处关键等待：

- `replaceHistory`：`waitForIdle()` 后、`clearStaging()` 前 `await waitForSaves()`；
- `removeSessionData`：`waitForIdle(id)` 后 `await waitForSaves()`，再删库。

这样导入替换或删除会话时，不会出现「旧快照在事务提交后写回」的幽灵记录。

### 2.3 导入期间不写正式存储

`persist` 现在在 `importingHistory` 为真时只登记 `unsavedSessions` 并直接返回，不发起 `saveSession`：

- 导入成功：`replaceHistory` 会清空 `unsavedSessions`；
- 导入失败：`finally` 里的 `retrySaveSessions` 在 `importingHistory` 复位后补写。

这比「靠 IndexedDB 事务创建顺序兜底」更明确，也避免旧的整会话写入与新数据竞争。

---

## 三、上游大图修复（#3）

移植自上游 v0.1.3 的 `474629c`（「修复超大图片导致聊天请求失败」），保持行为一致：

| 文件 | 改动 |
| --- | --- |
| [resizeUploadImage.ts](../src/utils/resizeUploadImage.ts) | 新增：解码图片，长边 >4096 时按比例缩放；JPEG/WebP 优先沿用原格式，其余 PNG |
| [client.ts](../src/services/api/client.ts) | 图片上传（`purpose === null`）前调用 `resizeUploadImage(file, signal)` |
| [attachments.ts](../src/services/attachments.ts) | 新增 `checkImageFileIds`：复用旧 `file_id` 前检查本地原件，超限返回 `null` 触发补传 |
| [types.ts](../src/services/chat/types.ts) | `FileAttachment` 新增可选 `imageSizeChecked` |
| [store.ts](../src/services/chat/store.ts) | 发送时标记已检查；`saveServerIds` 接受 `null` 并维护标记；`prepareFiles` 在补传前检查旧图片 |

行为要点：

- 新上传的草稿图片：上传时即缩放，`imageSizeChecked: true`；
- 历史图片：有 `serverId` 但未标记检查时，读取本地原件；超限则清 ID、重新上传缩放副本；
- 导入的图片：`serverId` 为 `null`，检查跳过，首次补传时由 `uploadFile` 缩放；
- 本地无原件：保留原 ID，不误删。

未新增 DOM 测试（`Image`/`canvas` 在 node 环境不可用）；由真实上传路径与 `tsc`/build 覆盖，真机验证待补。

---

## 四、其余三件

### 4.1 `read_link` 配对（#4）

[reply.ts](../src/services/chat/reply.ts) 的 `toAssistantParam` 现在先建立两张表：

- `readLinkCalls`：所有 `kind === 'read_link'` 的 `server_tool_use` ID；
- `readLinkResults`：所有 `kind === 'read_link'` 的 `web_fetch_tool_result`，按 `tool_use_id` 索引。

`unusableReadLinks` 收集三类：

1. 有结果没有调用（孤立结果）；
2. 有调用没有结果（孤立调用，典型是用户中途停止阅读）；
3. 成功结果但 `signature` 为空。

只有不在 `unusableReadLinks` 里的调用/结果才回传。失败结果（`web_fetch_tool_result_error`）没有签名但配对完整，仍按原样回传。这样即使服务端强校验配对，中断阅读也不会让后续每轮请求都 400。

### 4.2 归档会话设置（#2）

[format.ts](../src/services/chat/history/format.ts) 新增可选字段：

```ts
export type SessionSettings = {
  system_prompt: string | null
  thinking: boolean | null
  search: boolean | null
  max_output_tokens: number | null
}
```

- `toSessionFile`：只有至少一项设置被覆盖时才写 `session_settings`；全部未设置时不写，保持官方归档形状；
- `schema.ts`：`session_settings` 缺省时整块不出现；存在时字段类型严格校验，缺省字段按 `null`；
- `toLocalSession`：`null` 映射回 `undefined`，旧归档/官方归档回落默认/全局；
- 版本仍为 `export_format_version: 3`：官方归档可导入；本 fork 的扩展字段按未知字段处理（官方客户端预期忽略）；
- [history/README.md](../src/services/chat/history/README.md) 与两份根 README 已同步说明。

### 4.3 触屏操作（#5）

沿用 [SessionItem.module.css](../src/components/sider/SessionItem.module.css) 已有的 `@media (hover: none)` 模式：

| 文件 | 规则 |
| --- | --- |
| [AssistantMessage.module.css](../src/components/messages/AssistantMessage.module.css) | `.actions { opacity: 1 }` |
| [UserMessage.module.css](../src/components/messages/UserMessage.module.css) | `.actions { opacity: 1 }` |
| [ChatInput.module.css](../src/components/chatInput/ChatInput.module.css) | `.remove { opacity: 1 }` |
| [FileCard.module.css](../src/components/files/FileCard.module.css) | `.remove { opacity: 1 }` |

只改可见性，不改布局；桌面 hover 体验保持原样。

---

## 五、测试与验证

### 新增测试

| 文件 | 覆盖 |
| --- | --- |
| [store.test.ts](../src/services/chat/store.test.ts) | 新对话发送 → 流式归并 → `done` → `db.saveSession`；mock 存储与网络，保留真实树/投影/状态机 |
| [reply.test.ts](../src/services/chat/reply.test.ts) | 孤立调用、孤立结果、失败结果配对、原有缺签名用例 |
| [roundtrip.test.ts](../src/services/chat/history/roundtrip.test.ts) | 会话级设置往返；全部未设置时不写扩展字段 |
| [schema.test.ts](../src/services/chat/history/schema.test.ts) | 设置字段校验、缺省归档、部分字段按 `null`、非法类型报错 |
| [nativeExport.test.ts](../src/services/chat/history/nativeExport.test.ts) | 原生桥分块 Base64、完成/取消、无桥回退 |
| [exportArchive.test.ts](../src/services/chat/history/exportArchive.test.ts) | 导出 ZIP 可被 `readArchive` 解析，含 `session_settings` 与图片原件 |

### 命令结果

```text
node node_modules/typescript/bin/tsc -p tsconfig.json        exit 0
node node_modules/vitest/vitest.mjs run --pool=threads       14 files / 101 tests passed
node node_modules/oxlint/dist/cli.js src rspack.config.ts scripts   0 warning / 0 error (154 files)
node scripts/build.mjs                                       Rspack compiled successfully in 1.40 s
```

> `--pool=threads` 仍是本会话沙箱绕开 fork `EPERM` 的方式；CI 使用默认 `forks`。

### 尚未验证

1. **真实 API**：孤儿 `read_link` 的修复方向正确，但「服务端是否强校验配对」仍只在真实请求中可确认；
2. **Android 真机**：触屏常显、缩放后的图片上传、流式期间杀进程恢复均未在本轮连接设备验证；Android 导出已在真机验证（见第八节）；
3. **官方客户端兼容**：本 fork 导出的 `session_settings` 是否被 DeepSeek 网页端导入器忽略，需要在网页端实测一次；
4. **流式写放大**：2 秒整会话写入在超大/超长会话下的 CPU 与 IDB 压力未做 profiling；
5. **P1 #6 剩余**：`fake-indexeddb` 的完整存储集成测试、多标签页协调、导入事务回滚仍未补。

---

## 六、改动文件

```text
.github/workflows/ci.yml                     （08 已加，本轮未改）
README.md / README.zh-CN.md                  （归档设置与 Git Bash 说明）
src/services/chat/history/README.md          （session_settings 扩展说明）
src/services/chat/store.ts                   （周期落盘、saveTasks、图片检查接线）
src/services/chat/store.test.ts              （新增）
src/services/chat/reply.ts                   （read_link 配对）
src/services/chat/reply.test.ts              （配对用例）
src/services/chat/types.ts                   （imageSizeChecked）
src/services/chat/history/format.ts          （SessionSettings）
src/services/chat/history/schema.ts          （可选字段校验）
src/services/chat/history/toArchive.ts       （导出设置）
src/services/chat/history/toLocal.ts         （导入设置）
src/services/chat/history/roundtrip.test.ts  （设置往返）
src/services/chat/history/schema.test.ts     （设置校验）
src/services/attachments.ts                  （checkImageFileIds）
src/services/api/client.ts                   （上传前缩放）
src/utils/resizeUploadImage.ts               （新增，移植上游）
src/components/messages/AssistantMessage.module.css
src/components/messages/UserMessage.module.css
src/components/chatInput/ChatInput.module.css
src/components/files/FileCard.module.css
src/services/chat/history/nativeExport.ts     （新增，原生导出桥客户端）
src/services/chat/history/nativeExport.test.ts（新增）
src/services/chat/history/exportArchive.test.ts（新增，ZIP 回归）
src/components/settings/SettingsDialog.tsx    （导出分支：原生分享 / 浏览器下载）
android/app/src/main/java/com/chatdemo/app/HistoryExport.java（新增）
android/app/src/main/java/com/chatdemo/app/MainActivity.java （注入 JS 接口）
```

---

## 八、追加修复：Android 导出（2026-11-22）

### 现象与根因

- 现象：Android App 内点「下载」后没有文件；桌面浏览器正常。
- 真机复现（Android 14 / WebView 130）：导出逻辑走完并创建了
  `blob:https://localhost/...` 的 anchor，`download` 文件名正确，但 WebView 没有
  DownloadListener，系统下载器也收不到 blob，文件不会落地。
- `navigator.share` 在该 WebView 中为 `undefined`，Web Share API 不可用。

### 修复

| 层 | 改动 |
| --- | --- |
| Android | 新增 [HistoryExport.java](../android/app/src/main/java/com/chatdemo/app/HistoryExport.java)：`begin/append/finish/cancel` 接收分块 Base64，写入 `cache/exports`，完成后用 FileProvider + `ACTION_SEND` 弹系统分享面板 |
| Android | [MainActivity.java](../android/app/src/main/java/com/chatdemo/app/MainActivity.java) 在 `super.onCreate` 后注入 `HistoryExport` JS 接口 |
| Web | 新增 [nativeExport.ts](../src/services/chat/history/nativeExport.ts)：512KB 分块、Base64 编码、失败回滚；桌面无桥时回退浏览器下载 |
| Web | [SettingsDialog.tsx](../src/components/settings/SettingsDialog.tsx) 导出后按 `canNativeExport()` 分支；浏览器下载改为把临时 anchor 挂到 `document.body` 再点击（兼容 Safari/WebView 旧实现） |

### 真机验证

- 安装新 debug APK 后，`window.HistoryExport` 存在；
- 点「下载」后缓存生成 `cache/exports/deepseek_data-2026-11-22.zip`（14,305 bytes）；
- ZIP 含 `manifest.json`、5 个会话 JSON、`chat_session_index.json`，用
  `System.IO.Compression` 可正常打开；
- `topResumedActivity=com.android.intentresolver/.ChooserActivity`，系统分享面板已弹出；
- 桌面 Chromium 仍能下载（1,399 bytes，含 manifest/session/index）。

### 仍有限制

- 超大归档（数百 MB）会先在内存生成完整 Blob，再分块过桥；WebView 内存与分享面板
  对大文件的处理未做压力测试；
- 分享面板由用户选择保存位置（文件/网盘），不再直接写 Downloads；
- 原生桥暴露给 WebView 页面，依赖应用只加载本地 `https://localhost` 内容且不开放
  任意导航。

---

## 七、回滚

按文件恢复即可；新增文件直接删除：

```bash
git restore src/services/chat/store.ts src/services/chat/reply.ts \
  src/services/chat/types.ts src/services/chat/history \
  src/services/attachments.ts src/services/api/client.ts \
  src/services/chat/history/nativeExport.ts \
  src/components/settings/SettingsDialog.tsx \
  src/components/messages/AssistantMessage.module.css \
  src/components/messages/UserMessage.module.css \
  src/components/chatInput/ChatInput.module.css \
  src/components/files/FileCard.module.css \
  android/app/src/main/java/com/chatdemo/app/MainActivity.java \
  README.md README.zh-CN.md
rm src/services/chat/store.test.ts src/utils/resizeUploadImage.ts \
  src/services/chat/history/nativeExport.test.ts \
  src/services/chat/history/exportArchive.test.ts \
  android/app/src/main/java/com/chatdemo/app/HistoryExport.java
```

`dist/` 与 Android assets 是构建产物，重新 `pnpm build` 即可。
