# 项目分析与发展文档

> 本目录记录对 chat-demo（DeepSeek 官方演示客户端 fork）的完整分析思考与实施记录。01-05 产生于 2026-11-20 的深度工作会话（项目架构分析、与 AI Agent 项目/网页版对话的对比、优化发展方向规划、Android 打包实录、战略定位思考）；06 记录 2026-11-21 的定位转向与视觉演化。

## 文档索引（建议按序阅读）

| 文档                                                                         | 内容                                                                        | 关键结论                                                                   |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [01-project-analysis.md](01-project-analysis.md)                             | chat-demo 项目深度分析                                                      | 纯前端对话客户端，服务端智能 + 客户端存储，1.46 万行零测试的高质量参考实现 |
| [02-comparison-with-agent-projects.md](02-comparison-with-agent-projects.md) | 与 Agent 项目（ZCode/deepseek-harness/opencode/pi）及 DeepSeek 网页版的对比 | 分界线不在功能多少，在"智能循环、工具执行、状态事实"归谁                   |
| [03-development-roadmap.md](03-development-roadmap.md)                       | 优化发展总纲：九维度分析 + 五大产品方向 + P0-P3 路线图                      | 角色卡生态与会话树合并同步是两个差异化壁垒点（含 11-21 实施状态标注）      |
| [04-android-packaging.md](04-android-packaging.md)                           | Android Capacitor 打包与真机十项验证实录                                    | 含 MODIFY_AUDIO_SETTINGS 权限根因、CDP 测试方法学                          |
| [05-strategy-chat-client-vs-agent.md](05-strategy-chat-client-vs-agent.md)   | 战略定位：对话客户端 vs 移动端 Agent                                        | 不做 agent 不等于放弃 agent——积累的资产全部是 agent 前端的资产             |
| [06-personal-use-and-telegram-visuals.md](06-personal-use-and-telegram-visuals.md) | 个人使用转向 + Telegram 视觉语言全程（裁剪/主题实验封存/动效与手势系统）     | 颜色默认、动效/细节/手势 Telegram 化；含动效令牌表与全部效果清单           |

## 会话背景速览

- **分析对象**：`chat-demo` v0.1.2（fork 自 deepseek-ai/chat-demo，4 commits，5.1k star）
- **对照项目**（分析内容来自同期会话，源码位于 `C:\Users\m1381\SoftwareDevelopment\Agent-SourceCode\`）：
  - **ZCode**：智谱多端 AI 编程工作台，190 万行 TS，CLI 权威状态源 + 事件溯源 + V4 协议 + 桌面/手机远控
  - **deepseek-harness (dsh)**：DeepSeek 官方"一切皆插件" agent 运行时，379 包，Cordis 框架，append-only 会话日志
  - **opencode**：开源编程 Agent，Effect-TS + 事件溯源 + 投影，40+ 包 monorepo
  - **pi**：极简可扩展 agent harness，核心 loop 仅 2.5k 行，session 树，Chord v2 对象运行时
- **API 背景**：DeepSeek"全家桶应用 API"于 2026-11-13 上线（联网搜索、深度思考搜索、文件输入、阅读链接、安全审核、ASR/TTS），本项目即其官方参考实现

## 2026-11-21 状态速览（详见 06）

- **定位收敛**：仅个人长期使用；分发/积分/插件生态方向搁置
- **P0 地基五项全部落地**：vitest 安全网（90 测试）、运行时 API 地址、用量统计（全局+会话级）、allowBackup=false + storage.persist、schema 迁移框架
- **系统提示词定稿为会话级属性**：每个会话的「会话设置」面板中修改（信息/提示词/参数/用量），不经对话内容、无全局入口
- **视觉方向**：主题/颜色定制全部移除，默认观感 + Telegram 式动效/细节/手势（见 06 效果清单）
- 分支：`android-capacitor`（主线，顶端 `e1571f6`）、`telegram-theme-import`（主题导入实验封存）
