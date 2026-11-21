# 优化发展总纲：九维度分析 + 五大产品方向 + P0-P3 路线图

> 基于代码事实、竞品研究（LobeChat/Cherry Studio/NextChat、one-api/new-api、SillyTavern 角色卡生态）与 DeepSeek API 现状（全家桶应用 API 2026-11-13 上线；v4-pro 支持推理三档；峰谷定价闲时半价）

## ⚡ 实施状态（2026-11-21 标注，详见 [06](06-personal-use-and-telegram-visuals.md)）

**定位变更**：项目收敛为**仅个人长期使用**，分发/商业化相关方向（方向五、P3、维度 9）整体搁置。

- ✅ **P0 五项全部落地**（d05ba23…f313c78）：vitest 安全网（现 90 测试）、运行时 API origin 设置、用量统计（设置内全局 + 会话设置内会话级）、`allowBackup=false` + `storage.persist()`、schema 迁移框架（DB_VERSION 11 + MIGRATIONS 注册表）
- ✅ **系统提示词**：最终形态为**会话级属性**——每个会话的「会话设置」面板（`799d5e3`）中修改系统提示词/深度思考/搜索/max_tokens 并查看会话用量；不经对话内容修改、无全局设置入口（两轮设计修正后的定稿）
- ❌ **方向一（个性化主题）已撤销**：T1-T4 曾完整落地，个人使用定位下全部移除（`25b5664`/`5f15560`）；视觉方向转为「默认颜色 + Telegram 式动效/细节/手势」（06 号文档）
- 🔒 **主题导入实验封存**于 `telegram-theme-import` 分支（含真实文件规范的四项关键发现）
- ⏸️ P1 剩余项（快捷键/会话搜索/a11y/模型切换/上下文裁剪）与 P2（角色卡/同步）未动工，按需再启
- 📌 新增未列入原纲的方向：**视觉/交互打磨**（06）与「明确不做」清单新增：颜色主题定制（两次否定）、长会话虚拟滚动（无实测卡顿）

## 一、九维度全景

| #   | 维度           | 现状成熟度 | 核心矛盾                                                     | 优先级 |
| --- | -------------- | ---------- | ------------------------------------------------------------ | ------ |
| 1   | 协议与模型能力 | ★★☆☆☆      | API 能力与客户端消费的落差（单模型、usage/image_url 未消费） | P0-P1  |
| 2   | 上下文工程     | ★☆☆☆☆      | 全量回传历史，长会话必然撞墙且用户无感                       | **P0** |
| 3   | 数据与可靠性   | ★★★☆☆      | ZIP 格式地基好，但 IndexedDB **无 schema 迁移**              | P0-P2  |
| 4   | 性能           | ★★★☆☆      | rAF 节流+版本缓存已有；无虚拟滚动                            | P2     |
| 5   | 安全           | ★★☆☆☆      | Key 明文 localStorage；Android `allowBackup=true` 暴露面     | P1     |
| 6   | 用户体验       | ★★★☆☆      | 移动端佳；无 a11y 体系/快捷键/会话搜索                       | P1-P2  |
| 7   | 产品能力       | ★☆☆☆☆      | 主题/角色/同步/插件/积分五方向待分层                         | P1-P3  |
| 8   | 工程质量       | ★☆☆☆☆      | **零测试**——所有后续改动的安全网缺失                         | **P0** |
| 9   | 商业与分发     | ☆☆☆☆☆      | 从工具变服务，引入合规义务                                   | P3     |

## 二、逐维度具体内容

### 维度 1：协议与模型能力

1. 模型切换（`initial.model` 管道已存在；v4-pro 纯文本需按模型裁剪附件策略）+ 推理强度分档
2. 用量面板（usage 已回传未展示）+ 峰谷定价估算
3. 图搜结果展示（`image_url` 存量字段激活）
4. max_tokens 设置（文档确认生效，限单步输出）
5. 三协议抽象层（远期，测试床价值：官方"被忽略参数"矩阵即测试用例）
6. 独立 Search/Fetch/OCR API 的 UI 级调用（不经模型，同时是插件 L2 的通信证）

- ❌ 不做：temperature 等采样参数（扩展模式服务端忽略）

### 维度 2：上下文工程（三步）

1. 计量：本地 token 估算（按 usage 回传值反推校准）+ 请求前预算显示
2. 裁剪：超阈值保留最近 N 轮 + 本轮 read_link 签名块；被裁轮次 UI 标记
3. 预警：接近上限输入框提示
4. 与角色卡 character_book 协调（动态内容放 system 末尾保前缀缓存）

### 维度 3：数据与可靠性

1. **schema 版本化 + 迁移框架**（单调整数 + 相邻迁移函数链，参考 dsh v0→v4 无洞链的轻量版）——一切数据结构改动的前提
2. `navigator.storage.persist()` 防驱逐 + `estimate()` 配额监控
3. 自动备份提醒（基于 updatedAt）
4. 导出格式 v4（含设置/预设/主题）
5. 跨端同步（见方向二）

### 维度 4：性能

1. 长会话虚拟滚动（流式中末条消息单独处理）
2. Markdown 块级 memo（AST 节点按内容哈希缓存）
3. Android 冷启动分解计时（CDP 工具可量），目标 <1.5s
4. 附件图片懒加载 + 原件压缩存储
5. 首屏 bundle 分析（高亮/公式已是异步 chunk）

### 维度 5：安全

1. 🔴 **`allowBackup="false"`**（Android 云备份会带走聊天记录与 Key，一行修复）
2. CSP meta（先审计 eval/unsafe-inline 存量再收紧）
3. Key 输入框 autocomplete="off" + 输入法泄漏文档提醒（真机实测遇到：Key 前缀进输入法候选记忆）
4. Key 加密存储收益有限（真正解法是网关令牌替代）

### 维度 6：用户体验

1. 会话内全文搜索（MiniSearch + CJK 双字分词 + IndexedDB 索引）
2. 快捷键 + 命令面板（Ctrl+K）
3. a11y 系统化（焦点陷阱/Esc/ARIA——自研组件库分内事）
4. i18n 扩语言（结构就绪）
5. 消息收藏/引用回复/分享卡片（Canvas 长图导出）
6. 导出 Markdown
7. PWA（manifest + SW 离线壳，与静态定位兼容）

## 三、五大产品方向深度分析

### 方向一：个性化主题

| 层级 | 内容                                                                               | 工作量     |
| ---- | ---------------------------------------------------------------------------------- | ---------- |
| T1   | 强调色选择器（CSS 变量注入）                                                       | 2-3 天     |
| T2   | 字号/消息宽度/圆角                                                                 | 3-5 天     |
| T3   | 聊天背景/气泡/主题包 JSON                                                          | 1 周（缓） |
| T4   | **Material You 动态取色**（Capacitor 原生模块读 monet 强调色）——竞品无人做的差异化 | 1-2 周     |

### 方向二：跨端同步

**竞品的坑**：Cherry Studio WebDAV 是整包覆盖，issue #5797/#6979 均抱怨无法合并。
**本项目的结构优势**：①会话是天然合并单元；②**消息树天然容忍分叉**——两台设备各自新增的回复可都保留为兄弟分支（BranchSwitcher 已有 UI），冲突=新分支，语义自洽；③导入校验链复用。
**方案**（推荐 B）：

- A 手动 ZIP（现状）→ B **会话级快照同步 + 树合并**（每设备按设备 ID 上传，下载按会话 ID 合并：updatedAt 新者胜 → 树节点按 id/createdAt 归并 → ID 冲突挂兄弟分支）→ C CRDT（过度设计：消息不可变+树+节点级 LWW 足够）→ D 服务端数据库（破坏定位，LobeChat 已占）
  **安全必做**：WebCrypto 端到端加密（PBKDF2 派生 AES-GCM），存储侧只见密文。
  工作量：同步引擎 3-4 周，存储后端可插拔（WebDAV 先行）。

### 方向三：插件/扩展

**协议事实**：扩展模式丢弃客户端 `tool_use` → LobeChat 式 function calling 工具插件在本协议无入口。
| 级别 | 形态 | 机制 |
|---|---|---|
| L1 数据级 | 角色包/提示词包/主题包 | JSON 分发导入（与方向一/四共用） |
| L2 UI 功能级 | 翻译按钮/卡片导出/新渲染器 | 构建时模块 + 远程 JSON 开关；或前端直调 Search/OCR API |
| L3 沙箱级 | 第三方代码 | iframe sandbox + postMessage（LobeChat SDK 模式）——引入 RCE 面，缓做 |

### 方向四：会话/角色设定（生态杠杆最大）

1. 地基：全局 system prompt 设置（store.ts:38 硬编码）+ Session 可选 `presetId`（兼容已有数据：可选字段+回退）
2. 助手预设 CRUD（新 objectStore）+ 欢迎页选择
3. **SillyTavern 角色卡导入**：PNG tEXt chunk（`chara` base64 JSON）解析 → 预设映射（description/personality/scenario 拼 system；first_mes 作首条 assistant 消息挂进树；character_book 按需注入）——接入 Chub 等全球最大角色内容生态
4. 进阶：`{{user}}/{{char}}` 占位符、多开场白

- ⚠️ 张力：角色扮演场景 vs safety_check high（对外分发保持 high 是合规底线）

### 方向五：分发 + 积分（性质变服务）

```
客户端（填服务令牌而非 DeepSeek Key）
  ▼
new-api/one-api 网关（令牌=积分额度，按 token 扣减；上游是你的 DeepSeek Key）
  ▼
api.deepseek.com
```

- **前置改造**：运行时 API origin（现为构建期常量 `__API_ORIGIN__`）
- **最大技术风险**：本项目用 Anthropic 兼容端点 + DeepSeek 扩展事件（server_tool_use/citations/title），通用网关以 OpenAI 格式为中心，**透传完整性必须实测**；备选自写薄反代（Cloudflare Worker + 令牌校验 + 计数，透传天然无损）
- 积分 UX：余额查询 + 本地用量累计（与用量面板共用）
- **合规红线**：对外提供 AIGC 服务需大模型接入备案、AI 生成内容标识（2025.9 施行标识办法）、渠道软著/App 备案；safety_check high 保持开启
- **务实路径**：先小圈子共享（配额隔离不公开分发）→ 验证透传 → 再评估公开化，商业投入保持可撤退

## 四、整合路线图

```
P0 地基（2-3 周，公共依赖）
  ① L1 单测安全网（vitest + reply/branches/zip 纯函数）←第一件事
  ② 运行时 API origin 设置项
  ③ 用量统计面板（token + 峰谷成本）
  ④ allowBackup=false + storage.persist()
  ⑤ schema 版本化迁移框架

P1 体验与产品（1-1.5 月，纯前端）
  主题 T1/T2 → 全局+会话 prompt → 助手预设
  快捷键+命令面板 → 会话搜索 → a11y → PWA
  模型切换 → 图搜展示 → max_tokens → 上下文裁剪

P2 数据与生态（1.5-2 月）
  角色卡导入（生态杠杆）
  WebDAV 同步 + 树合并 + E2E 加密
  分享卡片/Markdown 导出/虚拟滚动/CSP
  主题 T4 Material You

P3 基础设施与商业（按验证决策）
  网关 + 令牌积分（小圈子）→ 透传验证 → 签名/更新机制 → 公开化评估
  插件 L2 → L3（缓）
```

## 五、负面清单（明确不做）

1. 客户端 agent 工具（协议层无入口）
2. CRDT 全量实时同步（数据模型不需要）
3. 自建账号体系（网关已带）
4. 换第三方 UI 组件库（自研是包体积优势）
5. 采样参数 UI（服务端忽略，做了骗用户）
6. 默认 safety_check 降级（合规底线）

## 六、两个待拍板的战略决策

1. **服务端边界**：保持零后端（WebDAV + 现成网关）vs 自有轻后端（同步/账号/插件市场一体化）。建议：先用第三方验证需求，坐实再自建
2. **fork 与上游关系**：长期分叉（当自己的产品）vs 跟随贡献。建议：长期分叉为主，保留 upstream remote

## 七、差异化壁垒判断

- **角色卡导入**：借力全球最大角色内容生态（SillyTavern V2/V3 是事实标准）
- **会话树合并同步**：竞品公认没做好的痛点（Cherry Studio 两个高赞 issue），而消息树结构天生占优——冲突=新分支

## 参考来源

- [one-api](https://github.com/songquanpeng/one-api)｜[OneAPI 令牌积分机制](https://zhuanlan.zhihu.com/p/707769192)
- [Cherry Studio WebDAV](https://docs.cherry-studio-ai.com/pre-basic/data-settings/webdav)｜[#5797](https://github.com/CherryHQ/cherry-studio/issues/5797)｜[#6979](https://github.com/CherryHQ/cherry-studio/discussions/6979)
- [LobeChat 插件生态](https://github.com/siliconflow/lobe-chat/blob/main/README.zh-CN.md)｜[私有化部署](https://zhuanlan.zhihu.com/p/1891442054220985637)
- [SillyTavern 角色卡格式](https://tavernsprite.com/blog/sillytavern-character-card-format)｜[char-card-reader](https://github.com/lenML/char-card-reader)｜[V3 讨论](https://github.com/SillyTavern/SillyTavern/discussions/4518)
