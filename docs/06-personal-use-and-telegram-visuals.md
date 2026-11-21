# 个人使用转向与 Telegram 视觉语言（2026-11-21）

> 承接 [03-development-roadmap.md](03-development-roadmap.md)。产品定位从「可分发的个人产品」收敛为「**仅个人长期使用的工具**」后，视觉方向经历了三轮演化：全套主题系统 → 全部砍掉回到默认 → 以 Telegram 的「非颜色」视觉语言（动效/细节/手势）重建。本文记录完整决策链、技术清单与验证方法学。

## 一、定位转向与两轮裁剪

### 决策

当前目标仅为个人使用 → 一切「为他人存在」的功能都是负资产。判断标准三条：为分发存在的？死代码？两套重叠机制？

### 第一轮：主题/颜色系统全砍（`25b5664`）

砍掉内容（曾以 T0-T4 落地）：

- 主题包系统（JSON 校验、IndexedDB 主题库、内置四主题、导入导出）
- Telegram 主题格式解析（.attheme / .tdesktop-palette / .tdesktop-theme）
- 强调色机制（预设色板、自定义取色、Material You 动态取色）
- 聊天背景与壁纸（预设色、上传、主题壁纸、暗色压暗层）
- 动态 blob PWA manifest + pwa 图标
- 原生 PlatformColor 插件（状态栏联动、Monet、冷启动底色记忆；MainActivity 回到裸 `BridgeActivity`）

保留：明暗 light/dark/system（上游原生机制 `src/app/theme.ts`）、三层设计令牌、T0 的 rem 字号令牌与令牌纪律。

### 第二轮：外观控制项清零（`5f15560`）

字号钉死 m（根 16px）、密度钉死舒适、动效钉死开启；`appearance.ts` 引擎与 `AppearanceSettings` 组件整体删除，设置弹窗回到上游原始四组（主题/语言/朗读音色/位置信息）。启动时一次性清理 6 个外观遗留 localStorage 键。

**经验**：颜色相关的定制在本项目已被明确否定两次（个人使用定位 + 用户最终偏好默认观感）。除非定位再变，不要重建。

## 二、Telegram 主题导入实验（已封存）

曾按真实规范完整重写并真机验证（官方 night 主题经真实导入 UI 端到端应用），随后按「颜色保持原版」的方向修正封存于 **`telegram-theme-import` 分支**（101 测试绿）。若将来恢复，注意当时从真实文件挖出的四个规范事实（旧实现全踩坑）：

1. `.attheme` 分隔符是 **`=`**（不是 `:`）；颜色支持 `#rrggbb`/`#aarrggbb`/十进制整数（含负数，无符号展开）；alpha `00` 视为无值
2. 壁纸由 `WPS` 行标记开始——其后是**原始二进制图片字节**（JPEG/PNG/WebP 魔数扫描），旧格式才是 `WPS`/`WPE` 包裹的 base64 段
3. 官方桌面主题 ZIP 内调色板名为 **`colors.tdesktop-theme`**（不是 `colors.tdesktop-palette`）
4. 桌面调色板值带**分号结尾**，且存在**键引用**（`historyTextInFg: windowFg;`），需忽略；真实键名是 `windowActiveTextFg`/`windowBoldFg`

权威解析参考：[attheme-js](https://github.com/snejugal/attheme-js)（parseContents 的规范实现）、[DrKLO/Telegram](https://github.com/DrKLO/Telegram)。

## 三、Telegram 视觉语言系统（现行，颜色保持默认）

### 设计原则

- 颜色一律默认令牌；只做动效、交互细节、手势
- 动画只用 transform/opacity（合成器友好）；一套令牌驱动全部场景
- Telegram-X 编排哲学：「用尽可能少的 animator，避免失步」——一个状态变更驱动一条 transform 链
- `prefers-reduced-motion` 全局兜底（global.css）

### 动效令牌（theme.css）

| 令牌 | 值 | 用途 |
|---|---|---|
| `--ds-ease-standard` | cubic-bezier(0.2, 0, 0, 1) | 通用（恰为 M3 emphasized） |
| `--ds-ease-decelerate` | cubic-bezier(0.05, 0.7, 0.1, 1) | 入场减速（M3 emphasized-decelerate） |
| `--ds-ease-sheet` | cubic-bezier(0.32, 0.72, 0, 1) | 面板/抽屉（TG iOS 曲线） |
| `--ds-ease-spring` | cubic-bezier(0.34, 1.56, 0.64, 1) | 按压回弹（过冲） |
| `--ds-duration-entering` / `--ds-duration-modal` | 210ms / 240ms | 入场 / 弹层 |

### 效果清单（全部真机实测）

**动效基座**（`8ff5272` + `8262f1a`）

| 场景 | 效果 |
|---|---|
| 消息入场 | 上浮 10px + 淡入 210ms（用户/助手） |
| 弹层 | 上浮 16px + 0.98 缩放，sheet 曲线 240ms；遮罩淡入 |
| 下拉菜单/选择器 | 4px 上浮淡入 140ms |
| 按压 | 快压 100ms + spring 回弹 320ms（两方向不同 transition 定义） |
| 会话条目/设置按钮 | hover 120ms 过渡 |
| 欢迎语 | 360ms 上浮淡入 |
| Toast | decelerate 曲线入场 |

**Telegram 式细节 P0**（`52d245a` + `9a3acc6`）

| 效果 | 说明 |
|---|---|
| 气泡尾巴 + 时间入泡 | 用户气泡右下尖角（同色 `::after`）+ 气泡内 HH:mm（右侧 58px 预留条）；连续同角色 5 分钟内成组收间距/收圆角（机制在位；本对话模型用户消息天然交替，实际呈现为单条态） |
| 日期分隔条 | 跨天消息间居中「今天/昨天/11月21日」+ 两侧细线 |
| 回底 FAB | 离底时悬浮输入区上方（sticky 两端统一定位），点击平滑回底；复用既有 sticky 跟随逻辑（上滑自动挂起） |
| 浮动日期胶囊 | 浏览历史滚动时吸顶显示视口日期，停止 900ms 淡出 |
| 抽屉内容后退 | 抽屉开时主内容 translateX(20%) scale(0.94) + 圆角 + 投影 |
| 涟漪 | 按压点扩散（`utils/ripple.ts` + `.tg-ripple`），会话条目/菜单项/下拉项 |

**微交互 P1**（`77d12d7`）

| 效果 | 说明 |
|---|---|
| 发送/停止 morph | 图标切换旋转 -90°+缩放入场（`.icon-morph`，重挂载触发） |
| 复制打勾 | 同款 morph，key 重挂载 |
| 生成状态小点 | 流式会话标题后三个品牌色跳动点（`SessionItem`） |
| 顶栏滚动隐藏 | 上滑浏览历史收起（`scrollRevealState`），下滑/近底露出；欢迎页不收起 |
| 遮罩模糊 | 抽屉遮罩 backdrop blur(2px) |
| 开场 stagger | 前 8 条消息 35ms 递增错落（backwards 填充防闪现） |

**手势 P2**（`e1571f6`）

抽屉重构为**常驻挂载 + transform 过渡**（取代 mount/unmount + keyframe 编排）：

- 横拖关闭：横向意图判定（`touch-action: pan-y`，纵向滚动不受影响）→ 拖拽中内联 transform/opacity 跟手、transition 归零 → 松手按 `resolveDrawerDrop`（位移 ≥38% 或速度 ≥0.45px/ms）决定去留
- 左缘 24px 右滑交互式拉出，同一判定；弹层打开或关闭过渡期不抢手势
- 判定逻辑纯函数化（`drawerGesture.ts` + 单测）

## 四、当前状态快照（2026-11-21）

- 分支 `android-capacitor` 顶端 `e1571f6`；**90 个单测**全绿（vitest，node 环境）
- 视觉相关架构：`theme.css`（令牌）→ 各组件 module.css（动画/过渡）→ `global.css`（涟漪/icon-morph/reduced-motion 兜底）；状态编排仅三处小 store（mobileSiderState / scrollRevealState / 既有设置）
- 外观设置项：无（明暗主题除外，属上游原生功能）
- 已知未做（明确搁置）：Android 15 预测性返回、触觉反馈（需 Manifest VIBRATE）、应用图标定制、长会话虚拟化（无实测卡顿不动）

## 五、验证方法学（本阶段沉淀）

延续 [04-android-packaging.md](04-android-packaging.md) 的 CDP 方法，新增两条硬经验：

1. **动效断言**：computed style 的 `animationName`/`animationDuration`/`transform`（矩阵值）即证据；退场用页内 `setInterval` 逐帧采样（CDP 往返延迟 > 动画时长，外部采样必错过窗口）
2. **⚠️ 探针伪影**：合成派发 scroll 事件会在原生事件后**重复触发** onScroll，把有状态的方向判定翻转（顶栏隐藏/回弹曾因此“假失败”）——涉及滚动/手势的验证**必须用 `adb shell input swipe` 真手势**，合成事件只可用于无状态断言
3. 视觉走查继续用截图 + vision-analyst 独立复核（对比度/遮挡/布局错乱）

## 附：本阶段提交时间线

| commit | 内容 |
|---|---|
| `3ecb47a` | T0 令牌纪律（保留） |
| `5e121df` / `0e2a0b0` | 主题系统 T1-T4 与补全（后被裁剪） |
| `25b5664` | 主题/颜色系统全砍 |
| `5f15560` | 外观三项钉默认、控制项清零 |
| `telegram-theme-import` 分支 | Telegram 主题导入（封存） |
| `8ff5272` | Telegram 动效基座 |
| `8262f1a` | 抽屉动效/投影/遮罩 + 微细节 |
| `52d245a` | 涟漪 + 抽屉 parallax |
| `9a3acc6` | 消息细节（尾巴/时间/分隔/FAB/浮动日期） |
| `77d12d7` | 微交互 P1 |
| `e1571f6` | 手势 P2 + spring |
