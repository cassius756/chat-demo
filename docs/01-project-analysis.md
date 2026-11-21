# chat-demo 项目深度分析

> 本文为 2026-11-20 对**上游原始状态**的分析快照（当时零测试、纯 web）。此后本 fork 已新增：vitest 测试体系（现 90 个）、Android Capacitor 打包、会话级设置（系统提示词/参数/用量）、运行时 API 地址、schema 迁移框架与 Telegram 式动效层——现状见 [README 状态速览](README.md) 与 [06](06-personal-use-and-telegram-visuals.md)。

## 一、项目定位

**DeepSeek 官方开源演示客户端**（v0.1.2，MIT，fork 自 deepseek-ai/chat-demo）——纯前端、无后端的 Chatbot，浏览器直连 `https://api.deepseek.com`。官方文档"演示客户端"一节对应的源码，实质是 **DeepSeek Messages API 扩展模式的参考实现**。

## 二、技术栈与工程特点

| 维度   | 选型                                                        |
| ------ | ----------------------------------------------------------- |
| 框架   | React 18 + TypeScript 7（约 1.46 万行源码）                 |
| 状态   | Zustand（无 Redux）                                         |
| 构建   | Rspack 2（SWC + lightningcss），产物支持 `file://` 直接打开 |
| 渲染   | mdast 自研 Markdown 管线 + Prism + KaTeX + Mermaid          |
| 存储   | localStorage（设置）+ IndexedDB / idb（会话与附件原件）     |
| 工具链 | oxlint + oxfmt（Rust 工具链）                               |

亮点：纯静态产物，`publicPath: 'auto'` + defer 脚本 + 相对路径资源，解压后双击 `index.html` 即可用。

## 三、架构分层

```
app/          布局、主题（CSS 变量 + prefers-color-scheme）、viewport（visualViewport 软键盘方案）
components/   base（自研 Button/Menu/Modal/Tooltip，零组件库依赖）
              chatInput（附件、拖拽、语音频谱）
              messages（消息树渲染、分支切换、朗读）
              markdown / search（来源卡片、引用悬浮卡）/ settings / sider
services/
  api/        协议层：client / types（260 行注释即文档）/ sse / parseEvent / errors / speech(ASR·TTS)
  chat/       核心域：store(1094行) / reply / branches / db / drafts
              history/  ZIP 导入导出子系统（schema/zip 读写/格式转换，自带 README）
  markdown/   解析、高亮、公式、图表
  speech/     录音与朗读
i18n/         中英文案
```

## 四、核心机制

### 1. API 协议 — Anthropic 兼容 Messages API

- `POST /anthropic/v1/messages`，`x-api-key` 鉴权；图片请求带 `anthropic-beta: files-api-2025-04-14`
- `streamMessage` 为 async generator：手写 SSE 解析，到 `message_stop` 结束；错误五分类（http/stream/network/interrupted/protocol），断流不臆测原因

### 2. 扩展模式全程开启

- 模型固定 `deepseek-flash`，`safety_check: high` 硬编码 → 所有请求进扩展模式（文档中"被忽略参数"由此而来，客户端确实不传 temperature/top_p 等）
- 工具声明：`deepseek_read_url` 恒开；`deepseek_web_search` 跟随"智能搜索"开关
- `title: {enabled: true}` 自动标题，手动重命名后取消本轮写入；`latest_reminder` 注入日期/星期/位置/语言五项元信息

### 3. 响应内容块 → 本地 ReplyBlock

- 精确实现官方渲染对照表：thinking（折叠+签名+计时）、server_tool_use + web_search_tool_result（搜索卡片）、web_fetch_tool_result（阅读网页）、text + citations（引用角标）
- `stop_reason: refusal` 时按协议丢弃已展示思考与正文
- **上下文回传策略**（reply.ts 的精髓）：历史思考不回传；搜索结果不回传；仅 `read_link` 调用+结果回传且**原样保留 signature**（服务端据此解密恢复网页上下文）；相邻文本合并、被思考/工具隔开的用空行连接
- 续写：仅 `stopped` 或 `done + max_tokens` 可作 prefill 前缀，保留本轮非空白思考及签名

### 4. 消息树与分支

- 会话是树：`rootMessageId` + `parentId` + `selectedChildId`；编辑提问/重新生成在父节点下**新增版本**不覆盖，旧分支可切换
- 展示与请求上下文共用当前选中路径 `getVisibleMessages`

### 5. 持久化与会话管理（store.ts，全项目最复杂处）

- 三级结构：sessions 元数据列表 → sessionCache（LRU 上限 5）→ IndexedDB 落盘
- 流式增量按 requestAnimationFrame 节流刷新内存，结束才落盘；`historyEpoch` 纪元计数解决导入替换与流式收尾的竞态
- 附件：本地 Blob → Files API 上传得 file_id → image/document 块引用；PDF/Word/PPT 走 `rich_layout_recognition`（服务端版面解析）
- **file_id 失效自愈**：从报错提取失效 ID → 清 serverId → 指数退避（最多 2 次）→ 补传重发

### 6. 历史导入导出（history/ 子目录）

- 与 DeepSeek 网页端导出的 ZIP 兼容（`export_format_version: 3`）：manifest + 会话 JSON + 索引 + 图片原件，自写 ZIP32 读写（CRC 校验、路径防穿越）
- 导入走"暂存区 → 校验 → 单事务原子替换"，失败保留原数据
- **注意**：不提供旧数据库迁移（后续演进必须自行补 schema 版本化）

### 7. 其他

- ASR 语音输入（AudioContext PCM 采集 + 实时频谱）、TTS 朗读（双音色）、拖拽/粘贴上传、双语 i18n、深色主题、移动端布局

## 五、代码质量评价

在"demo"里质量极高：纯函数化核心逻辑（reply.ts 可单测）、竞态处理极细致（epoch/abort/waitForIdle）、类型即文档、零 UI 组件库依赖。**零测试、CI 仅 type+lint** 是定位使然，但也是后续发展的最大风险点（详见 roadmap P0）。

## 六、与官方文档的对应关系

| 官方能力                | 本项目实现                                  |
| ----------------------- | ------------------------------------------- |
| 联网搜索 / 深度思考搜索 | 智能搜索开关 + thinking 开关                |
| 文件输入                | Files API + purpose 区分（版面解析/纯文本） |
| 阅读链接                | deepseek_read_url 恒开 + signature 回传     |
| 模型内容安全            | safety_check high 硬编码                    |
| 用户元信息标记          | latest_reminder 五项                        |
| 会话标题                | title.enabled + 手动重命名互斥              |
| 朗读 / 语音输入         | TTS / ASR（/v1/tools/tts、/asr）            |
| 被忽略参数              | 客户端确实不传（扩展模式）                  |
