# Android（Capacitor）打包与真机验证实录

> 2026-11-20 完成：从方案选型到真机十项场景全部通过。分支 `android-capacitor`，commit `3e6b3ed`。

## 一、路线选型

| 路线                    | 结论                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **① Capacitor（选定）** | 项目计划长期发展，插件生态（分享/通知/热更新）是刚需；android/ 是标准 Gradle 工程，不牺牲自写壳能力，是路线①的超集 |
| ② 自写 WebView 壳       | 仅当"永不碰原生功能"时才更优                                                                                       |
| ③ Tauri 2.0             | 对本项目收益不明显，多一套 Rust/NDK 工具链                                                                         |
| ④ PWA/TWA               | TWA 依赖 GMS，国内生态不可用                                                                                       |

**本项目为什么是"最好打包"的类型**：纯静态产物（file:// 可跑）、数据全在 localStorage/IndexedDB、自带移动端布局（viewport.ts 的 visualViewport 键盘方案 + 移动组件），web 侧 UI 零改动。

## 二、实施记录

### 环境事实（本机）

- Android SDK `%LOCALAPPDATA%\Android\Sdk`（platform android-36、build-tools 35/36、adb 可用）
- JDK 21：`C:\Users\m1381\SoftwareDevelopment\Environment\Java\jdk-21`（走项目内 gradle.properties，不设全局）
- Node v24.18.1、pnpm 11.9.0（用户级 .npmrc 走 npmmirror）

### 关键决策与偏差

1. **外链接管没有写**：读 Capacitor 源码发现 `Bridge.launchIntent` 默认把非应用源的外部 http(s) URL 以 `ACTION_VIEW` 抛给系统浏览器（blob:/data: 除外）——MainActivity 保持空壳，比计划少一段自定义代码
2. **键盘模式用 `adjustResize`**（计划原为 adjustNothing）：WebView + adjustNothing 下 visualViewport 不随键盘收缩，前端方案收不到信号；adjustResize 复刻移动浏览器行为，CSS 变量取值在两种环境一致，无双重压缩
3. **web 侧唯一改动**：`src/app/native.ts`（动态导入守卫 `Capacitor.isNativePlatform()`，浏览器版零开销）注册 backButton：侧栏开→关侧栏；否则 exitApp。main.tsx 加一行引入

### 踩过的坑（按发现顺序）

| 坑                         | 现象                                                                     | 解法                                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| pnpm script-shell          | `NODE_ENV=production` 前缀在 Windows cmd 下失败                          | `pnpm config set script-shell C:\Git\bin\bash.exe`（本机级）                                                                                                                                                             |
| Oracle 残留 java shim      | PATH 上 `java` exit 127 静默失败，gradlew 无声死掉                       | 脚本内显式 `JAVA_HOME=.../jdk-21`                                                                                                                                                                                        |
| **Capacitor 麦克风权限链** | Android 层已 `pm grant RECORD_AUDIO` 但 WebView 层 `NotAllowedError`     | **根因**：`BridgeWebChromeClient.onPermissionRequest` 的回调要求 `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` **全部通过**才 grant，后者未声明（正常权限，声明即授予）→ 整体拒绝。Manifest 补 `MODIFY_AUDIO_SETTINGS` 后修复 |
| 中文输入法组合态           | adb `input text` 的 ASCII 被当拼音缓冲吞掉（丢字、发送失效）             | 改用 CDP 注入（见测试方法学）                                                                                                                                                                                            |
| 物理点击坐标偏移           | CDP rect×scale 漏算 WebView 屏幕偏移，所有物理 tap 偏高 ~105px（状态栏） | uiautomator dump 拿真实 bounds 对照校准                                                                                                                                                                                  |
| CDP 无用户手势             | `.click()` 触发不了文件选择器                                            | 文件选择器必须物理点击                                                                                                                                                                                                   |

### 构建管线

```
pnpm android:build   # = pnpm build && cap sync android
pnpm android:apk     # = android:build + cd android && JAVA_HOME=... sh ./gradlew assembleDebug
```

产出：`android/app/build/outputs/apk/debug/app-debug.apk`（6.2MB）。App 身份：ChatDemo / `com.chatdemo.app`。

## 三、真机十项验证结果（全部通过）

| #   | 场景                      | 结果 | 证据                                                                    |
| --- | ------------------------- | ---- | ----------------------------------------------------------------------- |
| a   | 启动 + API Key 引导       | ✅   | 截屏确认设置弹窗渲染正常                                                |
| b   | 流式对话（思考+搜索双开） | ✅   | 思考块"用时1秒"、回答、自动标题"Short reply"、read_link"浏览 1 个页面"  |
| c   | 会话持久化                | ✅   | 退出重启后会话列表+消息内容完整恢复（IndexedDB）                        |
| d   | 附件文件选择器            | ✅   | documentsui.PickActivity 到前台                                         |
| e   | 语音输入                  | ✅   | 录音频谱+状态机（"结束录音并转写"）+ ASR 请求 200（854ms）              |
| f   | 朗读回答                  | ✅   | TTS 请求 200（1569ms）+ AudioContext 播放                               |
| g   | 外链跳转                  | ✅   | window.open → 系统浏览器前台，WebView 保持在 https://localhost 不被导航 |
| h   | 返回键两段行为            | ✅   | 侧栏开→关闭不退出；主界面→退出（native.ts 守卫生效）                    |
| i   | 软键盘适配                | ✅   | 截屏确认输入框在键盘上方完整可见                                        |
| j   | 深色模式跟随              | ✅   | matchMedia=true + 完整深色主题截屏                                      |

## 四、CDP 测试方法学（可复用资产）

debug 构建的 WebView 支持 Chrome DevTools 协议，`android/cdp-eval.mjs` 是注入工具：

```sh
PID=$(adb shell pidof com.chatdemo.app)
adb forward tcp:9222 localabstract:webview_devtools_remote_$PID
# 从 http://127.0.0.1:9222/json 取 webSocketDebuggerUrl
node cdp-eval.mjs '<ws-url>' '@expression.js'   # @ 前缀表示从文件读表达式
```

**已验证的能力**：

- 注入 textarea 文本（native setter + input 事件，绕开输入法组合态）+ 点击按钮（按 aria-label 定位）
- `performance.getEntriesByType('resource')` 断言 ASR/TTS 请求及状态码
- `matchMedia('(prefers-color-scheme: dark)')` 断言主题跟随
- 会话/消息 DOM 状态检查（替代视觉判断）

**局限**：无用户手势（文件选择器等需物理点击）；物理点击坐标需 +状态栏偏移（或用 uiautomator dump 校准）。

## 五、维护提示

- 改 web 代码后重打包：`pnpm android:apk`（约 1 分钟）；只改原生层：直接 gradlew
- `android/local.properties`（SDK 路径）不入库；`android/.gitignore` 已覆盖产物
- 正式分发前必做：签名 keystore（丢失=无法升级）、~~`allowBackup="false"`~~（✅ 已于 `f52d177` 落实，aapt 复核 0x0）、应用图标（❌ 仍为 Capacitor 默认）、更新检查机制
- ⚠️ 已知残留风险：blob:/data: URL 的 target=\_blank（附件 PDF 预览）在系统浏览器打不开——真机未复现阻断，异常时该场景改应用内预览（后续轮次）

### 2026-11-21 更新

- `MainActivity` 曾为外观联动加入 PlatformColor 插件（状态栏染色/Monet 取色/冷启动底色），随个人使用裁剪已移除，**回到裸 `BridgeActivity`**（`25b5664`）
- CDP 方法学新增两条硬经验（详见 [06 第五节](06-personal-use-and-telegram-visuals.md)）：
  1. 动效断言用 computed style（animationName/transform 矩阵）；退场逐帧采样须**页内** setInterval（CDP 往返延迟大于动画时长）
  2. **合成 scroll 事件会在原生事件后重复触发监听器、翻转有状态的方向判定（探针伪影）**——滚动/手势验证必须用 `adb shell input swipe` 真手势
- 手势层注意：抽屉拖拽依赖 `touch-action: pan-y` 与 pointer 事件，混合原生返回键行为（native.ts backButton）已共存验证
