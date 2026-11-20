# 与 Agent 项目及网页版对话的对比分析

> 对照对象：ZCode、deepseek-harness（dsh）、opencode、pi（四个 TS agent 项目，分析源自同期会话，源码在 `Agent-SourceCode/` 目录）+ DeepSeek 网页版

## 一、总判断

> **chat-demo 是"服务端智能 + 客户端存储"的对话 UI 客户端；agent 项目是"客户端智能 + 客户端执行"的运行时；网页版是"服务端智能 + 服务端存储"的 SaaS 产品。分界线不在功能多少，而在"智能循环、工具执行、状态事实"这三样东西归谁。**

### 智能-状态光谱

```
状态→        客户端                          服务端
智能↓  ┌─────────────────────────┬──────────────────────┐
服务端  │ chat-demo（本地会话+渲染） │ DeepSeek 网页版        │
客户端  │ pi / opencode / dsh /    │ （不存在：工具要碰本地  │
       │ ZCode（本地 loop+执行）    │   文件系统）           │
       └─────────────────────────┴──────────────────────┘
```

## 二、全景对照表

| 维度       | chat-demo               | DeepSeek 网页版 | pi                   | opencode                       | dsh                            | ZCode                            |
| ---------- | ----------------------- | --------------- | -------------------- | ------------------------------ | ------------------------------ | -------------------------------- |
| 本质       | API 对话客户端          | SaaS 对话产品   | 极简 agent harness   | 编程 Agent                     | 插件化 agent 运行时            | 多端 Agent 工作台                |
| 智能循环   | **无**（服务端代执行）  | 服务端          | 本地 loop（2.5k 行） | 本地 loop（事件溯源）          | 本地 loop（插件可替换）        | 本地 turn 相位机                 |
| 客户端工具 | **零**                  | 无              | 扩展注册             | ~20 内置 + MCP                 | 60+ 包组能力                   | 45 工具 + 权限引擎               |
| 执行面     | 无（纯浏览器渲染）      | 无              | 本地进程/容器        | 本地 + 沙箱                    | bwrap/Seatbelt/ACL 沙箱        | Job Object 进程树                |
| 状态事实   | 消息树快照（IndexedDB） | 服务端 DB       | JSONL session 树     | EventTable + 投影              | append-only 事件日志 + surface | SQLite + SessionEvent 投影       |
| 协议角色   | 协议**消费者**          | 闭源            | 协议生产者（RPC）    | 协议生产者（HttpApi 代码生成） | 协议生产者（格式迁移链 v0→v4） | 协议生产者（V4 wire + CAS 幂等） |
| 规模       | 1.46 万行 / 4 commits   | —               | 26 万行              | 40+ 包                         | 95 万行                        | 190 万行 + 757 E2E               |

## 三、本质差异逐条

### 1. 智能循环归属（最根本）

chat-demo **没有 agent loop**。一次"搜索+阅读+回答"的多步推理由服务端扩展模式完成——客户端只做事件归约（`applyEvent`）与下一轮回传。按 dsh 定义（step = 模型请求 + 工具调用，turn = 若干 step），chat-demo 一次流式请求只对应一个 step 的"模型侧半段"。

**协议层的"拒绝信号"**：reply.ts 遇到 `tool_use`（客户端工具调用块）直接标记 `prefix: false` 丢弃——协议预留了客户端工具的位置，实现上明确关上了这扇门。同一份 Messages 协议，agent 项目把 `tool_use` 当执行指令，chat-demo 当不可识别内容。

### 2. 会话模型：结果快照 vs 事件事实

- **pi 的树是事实本身**：entry 持久化、compaction summary 也是树节点、fork/回放从树重建
- **chat-demo 的树是 UI 选择器**：`getVisibleMessages` 线性化当前路径，其他分支在上下文回传时消失；存的是最终结果快照（文本/citations/签名），**不可重放**
- agent 项目全部事件溯源（dsh 硬不变量"模型可见即可从日志重建"；ZCode 100+ SessionEvent 折叠投影）——**chat-demo 刻意不存过程，agent 项目刻意只存过程**

### 3. 安全模型：渲染边界 vs 操作系统边界

chat-demo 的安全面全在渲染层（Markdown 消毒、链接白名单、Key 的 XSS 面），不需要权限系统与沙箱。agent 项目是 OS 级（dsh 三档沙箱 + 副作用契约 + 单向收紧审批；ZCode argv 级 Bash 只读判定 + 权限五模式）。**这是产品形态决定的，给 chat-demo 加这些是负资产。**

### 4. 上下文管理：全量回传 vs 压缩治理

chat-demo 全量回传当前分支（仅过滤错误/拒绝/空轮），无 token 计数无压缩——把这个问题外包给服务端。agent 项目这是最重子系统（dsh 双触发压缩 + surface 遮蔽 + 不切断 tool-call/result 配对；ZCode microcompact/autocompact + 模型切换前先压缩）。

### 5. 协议角色：消费者 vs 生产者

chat-demo 消费一份封闭完备的 wire 协议（260 行 types.ts），全部态度是"精确适配 + 忠实回传"（signature 原样保留、被忽略参数不传）。agent 项目全是协议作者（能力位协商、commandId 幂等、baseRevision CAS、无洞迁移链、代码生成客户端）。

### 6. 工程治理：差两三个数量级，但是定位而非缺陷

dsh 83 个 verify gate + per-file 100% 覆盖；ZCode 机器可执行架构治理 + 757 E2E；pi erasable-only TS + GC 测试。chat-demo 零测试。因果方向：**不是治理弱所以小，而是智能循环外包了，所以不需要那些治理。**

## 四、与 DeepSeek 网页版的区别

智能架构相同（服务端循环、服务端工具），差别在产品形态三层：

1. **状态归属**：网页版会话在服务端（账号、多端同步）；chat-demo 全在浏览器本地，无账号无同步——README 明说"API Key、历史对话和上传的图片只保存在你的浏览器本地"
2. **商业 vs 标本**：网页版是商业产品；chat-demo 是**网页端体验的开源协议标本**（搜索卡片/思考折叠/引用角标视觉刻意对齐网页端），能导入网页端导出的历史 ZIP——是网页端的"本地化平移"而非替代品
3. **演进速度**：网页版闭源快迭代；chat-demo 4 个 commit，跟随应用 API 同步发布

## 五、三个形态呼应（生态联系）

1. **`server_tool_use` + 结果块 ≈ 最小 agent 协议**：调用块/结果块按 id 配对 + 原样回传，与 agent 项目 tool call/result 配对回传同构——DeepSeek 把 agent 工具循环"压扁成协议常量"外包给服务端
2. **dsh 与 chat-demo 是同一生态的上下游**：dsh 0.2.x 默认搜索已切 `web-deepseek-api`（直连 DeepSeek Search/Fetch API）——chat-demo 演示的应用 API 正是 agent 项目消费的上游能力。**官方分层：chat-demo 教你用对话 API，dsh 教你建 agent，刻意不做同一层**
3. **continue/prefix 机制是唯一"agent 味"的部分**：prefill 续写治理（保留本轮思考+签名、空内容防拒）精细度不亚于 agent 的续跑处理，但规模止步于"半步"

## 六、结论

chat-demo 在生态中的正确定位：**服务端智能的最完整消费者 + 官方协议的参考实现**。它的优化空间在"更完整地消费 API 能力"与"客户端体验深度"，而不是"变成 agent"——加本地工具执行意味着同时引入权限、沙箱、事件溯源、压缩治理，是从 1.5 万行到 10 万行以上的质变，且与 dsh 正面撞车。
