# 10 · Android 视觉对齐实施记录（2026-11-22）

> 承接 [07-independent-review.md](07-independent-review.md) 与 08/09。本轮以设备上的 DeepSeek 官方 2.8.0 为视觉参照，先落地“系统外壳”层面的改动：系统栏、品牌标记、App 图标/启动图、输入区状态、消息操作尺寸。内容层的 Telegram 气泡/动效保持不变。

---

## 一、实施结论

| 项目 | 改动 | 结果 |
| --- | --- | --- |
| 系统栏 | 原生 `SystemBarsTheme` JS 接口 + 主题色资源 | 浅色白底深色图标、深色深底浅色图标；导航栏不再黑条 |
| 品牌 | 新增自有对话气泡标记；首页动态问候 | “早上好，今天想聊点什么？”等三时段问候 |
| 图标/启动图 | 重绘自适应图标、legacy/round 图标、splash | 替换默认 Capacitor 蓝 X；APK 6.19MB |
| 输入区 | 空输入显示语音+附件；有内容才显示发送 | 对齐官方“发送是状态而非常驻按钮” |
| 消息操作 | 34px 按钮 + 20px 图标 + 48px 有效点击区 + 间距 12 | 复制/朗读/重新生成更易点、视觉更舒展 |
| 抽屉搜索 | 顶部搜索框；按标题过滤；无结果提示 | 对齐官方抽屉的信息层级 |
| 触感 | 原生 `Haptics.tap()`：发送/停止/复制 | 不申请 VIBRATE 权限的轻触反馈 |
| 横屏 | Activity 锁定 portrait | 手机横屏不再切桌面布局/出现挖孔黑边 |
| 会话操作 | 会话项“…”28px 外扩到 48px 点击区 | 触屏更稳 |
| 页面过渡 | Welcome/SessionView 200ms 淡入上移；会话切换按 id 重挂载 | 降低页面硬切感 |
| Splash 交接 | 原生 splash → 页内同款品牌标记 → 淡出 | 避免白闪/黑闪；含深色 splash |
| 预测性返回 | `enableOnBackInvokedCallback=true` | 抽屉/设置/主页返回链正常 |
| 侧栏动效 | 左右统一 300dp 抽屉/面板 + 主内容整体推挤 + 雾化遮罩；拖拽跟手 | 左右对称；官方实测 240dp，按右面板观感统一为 300dp |

未改：顶部栏滚动隐藏（项目既有的 Telegram 行为）、置顶分组、Android 15 edge-to-edge 完整适配。这些仍按 07/08 的清单推进。

---

## 二、系统栏

### 2.1 原生桥

[java/SystemBarsTheme.java](../android/app/src/main/java/com/chatdemo/app/SystemBarsTheme.java)：

- `apply(statusColor, lightStatus, navColor, lightNav)`；
- 在 UI 线程设置 `Window.setStatusBarColor/setNavigationBarColor`；
- 用 `WindowInsetsControllerCompat` 设置状态栏/导航栏图标深浅；
- [MainActivity.java](../android/app/src/main/java/com/chatdemo/app/MainActivity.java) 注入 `SystemBarsTheme` JS 接口。

### 2.2 Web 侧

[theme.ts](../src/app/theme.ts)：

- 主题实际生效时调用 `SystemBarsTheme.apply`；
- 浅色：`#FFFFFF` + 深色图标；深色：`#151517` + 浅色图标；
- `load` 与 `resize` 时重新应用，覆盖 Capacitor 在启动/旋转时重置系统栏的情况。

### 2.3 启动兜底

- [values/styles.xml](../android/app/src/main/res/values/styles.xml) 给 `AppTheme.NoActionBar` / `NoActionBarLaunch` 增加状态栏、导航栏颜色与图标深浅；
- [values-night/colors.xml](../android/app/src/main/res/values-night/colors.xml) + [values-night/bools.xml](../android/app/src/main/res/values-night/bools.xml) 提供深色资源；
- 即使 JS 还没执行，启动阶段也不会黑导航栏。

> 说明：`setStatusBarColor/setNavigationBarColor` 在 Android 15+ 的 edge-to-edge 下可能被忽略；当前 Android 14 设备验证通过，Android 15 需另做 insets 适配。

---

## 三、品牌与图标

- 新增 [BrandMark.tsx](../src/components/session/BrandMark.tsx)：自有蓝色圆角底 + 白色对话气泡 + 三个蓝点；不复用 DeepSeek 鲸鱼商标。
- [Welcome.tsx](../src/components/session/Welcome.tsx)：品牌标记 + 按时段问候（早/午/晚），替换单一静态文案。
- 图标：重绘 `mipmap-*/ic_launcher.png`、`ic_launcher_round.png`、`ic_launcher_foreground.png`；自适应背景改为品牌蓝 `#FF3964FE`。
- 启动图：重绘 `drawable*/splash.png` 为白底 + 蓝色气泡标记，替换 Capacitor 模板图。

---

## 四、输入区与消息操作

### 4.1 输入区

[ChatInput.tsx](../src/components/chatInput/ChatInput.tsx)：

- `hasDraftContent = text.trim() !== '' || attachments.length > 0`；
- 空输入：语音 + 附件；有内容：附件 + 发送；
- 发送按钮仍按 `canSend` 置灰，不再常驻一个不可用的蓝色箭头。

### 4.2 消息操作

- [CopyButton.tsx](../src/components/messages/CopyButton.tsx)、[ReadAloudButton.tsx](../src/components/messages/ReadAloudButton.tsx)、[AssistantMessage.tsx](../src/components/messages/AssistantMessage.tsx)、[UserMessage.tsx](../src/components/messages/UserMessage.tsx) 使用 `IconButton size="m"`；
- `AssistantMessage.module.css` / `UserMessage.module.css`：gap 12px、图标 20px、`::before` 外扩到 48px 点击区；
- 用户消息操作仍常显（触屏可达），后续可评估长按操作单。

### 4.3 抽屉搜索

- [Sider.tsx](../src/components/sider/Sider.tsx)：顶部搜索框、清除按钮、无结果提示；切换会话后自动清空；
- [sessionGroups.ts](../src/services/chat/sessionGroups.ts) 新增纯函数 `filterSessions`（忽略大小写与首尾空白）；
- 搜索仅过滤会话标题，不读取消息正文；全文搜索仍属 roadmap P1。

### 4.4 触感

- [Haptics.java](../android/app/src/main/java/com/chatdemo/app/Haptics.java) 提供 `tap()`，走 `View.performHapticFeedback(KEYBOARD_TAP)`，不申请 `VIBRATE`；
- [haptics.ts](../src/utils/haptics.ts) 在发送、停止、复制成功后调用；
- 系统关闭触感反馈时自动无效，不影响功能。

### 4.5 横屏与点击区

- [AndroidManifest.xml](../android/app/src/main/AndroidManifest.xml) 给 `MainActivity` 加 `android:screenOrientation="portrait"`：手机横屏不再切成桌面布局，也不会在挖孔侧留下黑带；
- [SessionItem.module.css](../src/components/sider/SessionItem.module.css) 的“…”按钮与 [Sider.module.css](../src/components/sider/Sider.module.css) 的搜索清除按钮用 `::before` 外扩到 48px 点击区；
- 真机验证：系统强制 `user_rotation=1` 时截图仍为 1080×2400 竖屏。

### 4.6 页面过渡

- [Welcome.module.css](../src/components/session/Welcome.module.css) 与 [SessionView.module.css](../src/components/session/SessionView.module.css) 增加 `page-enter`：200ms 淡入 + 上移 6px；`prefers-reduced-motion` 下关闭；
- [App.tsx](../src/app/App.tsx) 给 `SessionView` 加 `key={session.id}`，切换会话时重新挂载并触发过渡；
- 真机 computed style 验证：`animationName=page-enter-*`、`duration=0.2s`。

### 4.7 品牌 Splash 交接

- [index.html](../src/index.html) 增加页内 `#boot-splash`：白/深色底 + 与 App 图标同款蓝色气泡标记；
- [main.tsx](../src/main.tsx) 在 React 首次提交后的两帧淡出并移除，避免原生 splash 退场到首屏之间的白闪；
- 新增 `drawable-*-night-*` 深色 splash，系统深色模式下原生 splash 与页内 splash 同底色。

### 4.8 预测性返回

- Manifest `android:enableOnBackInvokedCallback="true"`；
- Capacitor App 的 `OnBackPressedCallback` 继续接管：抽屉打开时返回只关抽屉，设置弹窗返回只关弹窗，主页返回才退出；
- 真机验证：抽屉/设置返回后 `topResumedActivity` 仍为 ChatDemo，主界面返回退出。

### 4.9 侧栏推挤动效（对齐官方 DeepSeek）

对官方 2.8.0 慢放逐帧采样后确认：

- 抽屉宽约 **240dp**（1080px 屏约 660px）；
- 主内容**整体右移抽屉宽度**，不做缩放、不加圆角；
- 主内容被一层轻白蒙层 + 较强模糊压暗，而不是 Telegram 式缩小分层的深色遮罩；
- 抽屉本体只有轻微右缘阴影。

实现时发现左侧 240dp 与右侧会话设置面板 300dp 的推挤距离不一致，实际操作中右面板观感更完整。因此**统一为 300dp**：左右使用同一个 `--ds-panel-width`，主内容分别 ±300px，先消除左右差异；如果后续要求严格复刻官方宽度，只需把 `--ds-drawer-width` 与 `--ds-panel-width` 同时改为 240px。

对应实现：

- [theme.css](../src/app/theme.css)：`--ds-duration-drawer: 280ms`、`--ds-drawer-width: var(--ds-panel-width)`、`--ds-panel-width: 300px`；
- [App.module.css](../src/app/App.module.css)：`.mainRecede` 使用 `--main-push: 300px`，`.mainPush` 使用 `-300px`；主内容兼容拖拽变量；
- [Sider.module.css](../src/components/sider/Sider.module.css)：移动端抽屉 300px、280ms、轻阴影、白蒙层 + `blur(8px)`、去掉与右面板不一致的右描边；
- [useEdgeDrawer.ts](../src/components/sider/useEdgeDrawer.ts)：拖拽时同步写入 `--drawer-drag`/`--panel-drag` 与 `--main-transition: 0ms`，主内容跟手移动；松手回到类过渡；
- [SessionSettingsPanel.module.css](../src/components/session/SessionSettingsPanel.module.css)：右侧会话设置面板镜像同一套推挤/雾化语言。

真机验证：

- 左右侧栏均为 300dp（1080px 屏约 825px），主内容分别左/右移 300dp；
- 慢速边缘滑动中主内容与抽屉/面板同步位移；
- 左抽屉不再出现 240dp 与右面板 300dp 的推挤距离差异。

### 4.10 会话设置 P0（2026-11-22）

- 右侧栏移除重复的“深度思考/智能搜索”，只保留输入框里的开关；`draftSettings` 同步删除这两个字段，消除首页面板与输入框显示不一致。
- 系统提示词 textarea 的 placeholder 改为仓库已知的官方默认身份文本：

  ```text
  该助手为DeepSeek，由深度求索公司创造。
  ```

  说明文案改为“留空使用官方默认身份，自定义内容会整体替换默认身份”；“跟随全局”改为“恢复默认”。注意这只是仓库已知的 fallback，不宣称是官方服务端完整隐藏提示词。
- 提示词增加“未保存”状态；关闭面板、点遮罩、Esc、返回键或边缘滑动关闭时，若有未保存修改会弹出“放弃未保存的提示词？”确认。
- 未保存文本按会话暂存在内存 Map 中，切换会话/关闭面板后回来仍可继续编辑；刷新页面后清空。
- 会话输入框的 thinking/search 切回与全局一致的值时，自动清除会话覆盖（`undefined`），使“跟随全局”可恢复。
- 新增 [draftSettings.test.ts](../src/services/chat/draftSettings.test.ts)；测试 106/16 文件。

价格展示未在本轮 P0 中实现，仍待 usage 累计口径修正后再做。

### 4.11 会话设置 P1/P2（2026-11-22）

- 续写用量改为累加：`applyEvent` 接收续写前的基础 usage，`message_start`/`message_delta` 都与基础值相加，避免覆盖少计。
- 新增 [pricing.ts](../src/services/chat/pricing.ts)：按 `deepseek-flash` / `deepseek-v4-pro` 的公开价，区分缓存命中、缓存未命中输入、缓存写入（按未命中输入）、输出，并按北京时间工作日 9:00–12:00、14:00–18:00 峰谷计价。
- 会话用量区新增“估算费用”：按每条回答的 `model`、`createdAt` 和 usage 计算；已按 2026 年国务院节假日安排处理峰谷，不含文件解析/OCR/语音；页面不展示价格表，也不做预算提醒。
- 续写/缓存/峰谷/格式化均有单元测试；数据来自公开价表（2026-11-22 版），价格变化时需要更新 `pricing.ts`。
- 会话面板关闭时 `inert` + `aria-hidden`；关闭按钮 44dp；用量/费用计算仅在面板打开时执行。
- 输出上限支持导入的任意正值显示；0 按“不限制”处理，避免 Select 空值。
- 测试增至 **116/17 文件**；`pricing.test.ts` 覆盖峰谷、2026 节假日、缓存、v4-pro、会话聚合与格式化。

真机验证：`海盗船长文言答一` 会话显示输入 1,051 / 输出 167 / 缓存 0，估算费用 **¥0.0017**（该回答为周末请求，按空闲价；结果与本地面板一致）。

### 4.12 侧栏手势修复（2026-11-22）

真机复现出四个独立问题，均已在 [useEdgeDrawer.ts](../src/components/sider/useEdgeDrawer.ts) / [drawerGesture.ts](../src/components/sider/drawerGesture.ts) 处理：

1. **有消息的会话里左缘拉不出**：消息列表是可滚动区域，`usePreventPageScroll` 不会对可滚动目标 `preventDefault`；WebView 把边缘横滑判成原生横滚后发出 `pointercancel`，后续 `pointermove/up` 全部丢失（新对话主页没有滚动容器，所以能拉出）。现在手势开始后挂一个非被动 `touchmove` 捕获监听，命中横向意图即 `preventDefault` 并锁存到本次触摸结束；`pointercancel` 不再出现。
2. **打开后反向拖拽方向相反**：关闭拖拽把“朝关闭方向滑过的距离”直接当成 `out`（已拉出距离），`trackOut(0)` 会把抽屉瞬间移到 `-width`，然后越拖越往回收；遮罩/阴影也同步闪没。现在关闭拖拽用 `closeDragOut(distance, width)` 把 `out` 从 `width` 递减到 0，与打开拖拽共用 `(out - width) * openSign` 的几何公式。
3. **从会话项“更多”按钮开始拖拽无法关闭**：`SessionItem` 的 `.action` 对 `pointerdown` 做了 `stopPropagation`，面板上的冒泡监听收不到。现在关闭手势挂在 `onPointerDownCapture`，子元素停止冒泡不再影响；抽屉遮罩与会话设置遮罩也接入同一手势。打开手势的 window 监听同步改为捕获阶段，边缘落在会 `stopPropagation` 的元素上同样能拉出。
4. **拖拽松手被当成点击**：在会话项/按钮上滑完抬手可能触发原按钮或遮罩点击。现在只要本次手势已接管，松手后 400ms 内吞掉一次派生 `click`；`setPointerCapture` 也加了 try/catch，避免个别 WebView 抛错中断跟手。

顺带修正：`GHOST_GUARD` 不再用宽泛的 `[class*="overlay-"]`（会误伤文件卡片），改为 Modal 遮罩显式标记 `data-modal-overlay`；非主指针（第二根手指）不启动手势；手势进行中组件卸载时清掉根元素上的内联位移。

真机验证（`adb shell input swipe` 真手势，CDP 记录 pointer 事件）：

- 有消息的会话左缘滑动：`pointerdown → pointermove… → pointerup`，无 `pointercancel`，抽屉跟手拉出；
- 抽屉打开后向左滑：抽屉从 `0` 连续移动到 `-300px`，主内容从 `+300px` 回到 `0`，遮罩由 1 降到 0；
- 从“更多”按钮上开始向左滑、从遮罩上向左滑均能关闭；
- 右缘拉出与会话设置面板反向滑动使用同一套镜像逻辑。

测试：`drawerGesture.test.ts` 新增拖拽几何/边缘接管用例；总计 **122/17 文件**。

---

## 五、验证

- `tsc` 0 错误；
- vitest **122/122**（17 文件）；
- oxlint **0/0**（160 文件）；
- 生产构建成功；
- Android debug APK 构建成功（6.19MB），已安装到设备；
- 真机截图：浅色导航栏白底深色图标；深色导航栏深底浅色图标；首页品牌标记 + 动态问候；输入为空时无发送箭头，输入文字后发送箭头出现；消息操作图标明显增大；抽屉搜索可过滤 `OK` 两条会话并显示清除按钮；系统强制横屏时应用仍保持竖屏；页内 `#boot-splash` 已在首帧后移除，`page-enter` 动画为 0.2s；抽屉/设置返回后仍在应用内；左右侧栏均 300dp，主内容同步推挤。

---

## 六、仍待处理

1. **顶部栏**：官方常驻，当前仍滚动隐藏；需产品取舍。
2. **Android 15 edge-to-edge**：targetSdk 36，需 API 35 设备验证 inset/系统栏颜色行为。
3. **抽屉置顶/账号区**：搜索已补，置顶分组与账号头像仍未做。
4. **App 名称/版本**：仍为 ChatDemo / versionCode 1；若要分发需统一版本策略。
5. **平板/大屏**：当前锁定竖屏，未做平板横屏布局。

## 七、回滚

```bash
git restore android/app/src/main/java/com/chatdemo/app/MainActivity.java \
  android/app/src/main/res/values/styles.xml \
  android/app/src/main/res/values/ic_launcher_background.xml \
  src/app/theme.ts src/components/session/Welcome.tsx \
  src/components/chatInput/ChatInput.tsx \
  src/components/messages/AssistantMessage.tsx \
  src/components/messages/UserMessage.tsx \
  src/components/messages/CopyButton.tsx \
  src/components/messages/ReadAloudButton.tsx \
  src/components/messages/AssistantMessage.module.css \
  src/components/messages/UserMessage.module.css \
  src/components/sider/Sider.tsx src/components/sider/Sider.module.css \
  src/components/sider/SessionItem.module.css \
  src/components/sider/SessionItem.tsx src/components/sider/mobileSiderState.ts \
  src/app/App.tsx src/main.tsx src/index.html \
  src/components/session/SessionView.module.css src/components/session/Welcome.module.css \
  src/components/session/SessionSettingsPanel.module.css \
  src/app/App.module.css src/app/theme.css \
  src/components/sider/useEdgeDrawer.ts \
  src/services/chat/sessionGroups.ts \
  android/app/src/main/AndroidManifest.xml \
  src/i18n/zh.ts src/i18n/en.ts
rm android/app/src/main/java/com/chatdemo/app/SystemBarsTheme.java \
  android/app/src/main/java/com/chatdemo/app/Haptics.java \
  src/components/session/BrandMark.tsx src/utils/haptics.ts \
  src/services/chat/sessionGroups.test.ts
# 深色 splash 为新增资源目录
rm -rf android/app/src/main/res/drawable-night* \
  android/app/src/main/res/drawable-port-night-* \
  android/app/src/main/res/drawable-land-night-*
# 图标/启动图为二进制资源，按需从 git 恢复：
git restore android/app/src/main/res
```
