# 08 · 本地工具链修复记录（2026-11-22）

> 承接 [07-independent-review.md](07-independent-review.md) 中与**本地工具链/可复现性**相关的 P1/P2（数据层的 P1 仍在 07，本次未动）。本文只记录**实际落地**的修复、验证结果与仍需人工执行的环境步骤。仓库级修复全部已落地到工作区（未提交）；系统级只改了用户环境变量，没有改机器 PATH；复核时机器 PATH 已不含 Oracle javapath。

---

## 一、修复结论

1. **构建与打包不再依赖 POSIX shell**：`build`、`android:apk` 改为 Node 脚本；`rm -rf`、`NODE_ENV=`、内联 `JAVA_HOME=`、`sh ./gradlew` 全部移除。
2. **pnpm 版本锁定**：`packageManager: pnpm@11.9.0`、`engines.node >= 22.12.0`；CI 与 Pages 的 pnpm 版本同步为 11.9.0。
3. **pnpm 布局矛盾消除**：删除声明 `hoisted` 的 `.npmrc`；当前 isolated 布局是 pnpm 默认，且已用 `cap sync android` 实测通过。
4. **JDK 路径不再写死**：删除 `android/gradle.properties` 里的本机路径；新增 JDK/SDK 解析与用户环境安装脚本。
5. **本机用户环境已修复**：用户级 `JAVA_HOME`、`ANDROID_HOME` 已设置，`platform-tools` 与 `cmdline-tools` 已追加到用户 PATH；原值已备份。当前 DSH 新进程已继承这些值，Oracle javapath 也已不在机器 PATH。
6. **新增验证链路**：`pnpm check:env`、`scripts/android-apk.mjs`、`scripts/android-install.mjs`、`.github/workflows/ci.yml`、VS Code 配置。
7. **本次实测全绿**：`tsc` 0 错误、vitest **90/90**、oxlint **0/0**（149 文件）、生产构建 **1.17s**、Gradle **BUILD SUCCESSFUL in 25s**、APK 6.09MB。

---

## 二、仓库级改动

### 2.1 `package.json`：版本固定 + 跨平台脚本

```diff
+ "packageManager": "pnpm@11.9.0",
+ "engines": {
+   "node": ">=22.12.0"
+ },
  "scripts": {
    "dev": "rspack serve -c rspack.config.ts",
-   "build": "rm -rf dist && NODE_ENV=production rspack build -c rspack.config.ts",
+   "clean": "node scripts/clean.mjs",
+   "build": "node scripts/build.mjs",
    "type": "tsc -p tsconfig.json",
    "test": "vitest run",
-   "lint": "oxlint src rspack.config.ts",
+   "lint": "oxlint src rspack.config.ts scripts",
    "format": "oxfmt --write .",
    "android:build": "pnpm build && cap sync android",
-   "android:apk": "pnpm android:build && cd android && JAVA_HOME=... sh ./gradlew assembleDebug"
+   "android:apk": "pnpm android:build && node scripts/android-apk.mjs",
+   "android:install": "node scripts/android-install.mjs",
+   "check:env": "node scripts/check-env.mjs"
  }
```

为什么不再用 shell：

- `scripts/build.mjs` 在子进程环境里设置 `NODE_ENV=production`，直接调用 `node_modules/@rspack/cli/bin/rspack.js`，不经过 `rm`/`env`；
- `scripts/android-apk.mjs` 自己解析 JDK、设置 `JAVA_HOME`、调用 Gradle wrapper，不再依赖 Git Bash 的 `VAR=... cmd` 语法。

### 2.2 删除 `.npmrc`：isolated 才是现状

原 `.npmrc` 声明 `node-linker=hoisted`，但 `.modules.yaml` 实际是 `isolated`。本次实测：

```text
cap sync android
√ Copying web assets from dist to android\app\src\main\assets\public in 272.67ms
√ Updating Android plugins in 19.17ms
√ Sync finished in 0.704s
```

Capacitor CLI 8.6.2 在 pnpm isolated 布局下可以正常解析模板与 `@capacitor/app` 插件。因此删除 `.npmrc`，让安装使用 pnpm 默认布局，与 `node_modules` 现状和 CI 一致，同时消除 npm 读取项目 `.npmrc` 时的 `Unknown project config "node-linker"` 警告。

> 没有重装 `node_modules`：当前已是 isolated（299MB），删除 `.npmrc` 不改变它。下次 `pnpm install` 会继续用 isolated。

### 2.3 删除硬编码 JDK 路径

`android/gradle.properties` 原来写死：

```properties
org.gradle.java.home=C:/Users/m1381/SoftwareDevelopment/Environment/Java/jdk-21
```

已删除，改为注释说明由 `JAVA_HOME` 或用户级 `~/.gradle/gradle.properties` 提供。现在：

- `pnpm android:apk` → `scripts/android-apk.mjs` 解析 JDK 并以环境变量传给 Gradle；
- 直接 `cd android; gradlew ...` → 需要新终端里的 `JAVA_HOME`（已写入用户环境）；
- 仓库内不再包含任何个人绝对路径（`android/local.properties` 仍含本机 SDK 路径，但已被 `android/.gitignore` 忽略，属预期）。

### 2.4 CI 与 Pages 对齐

新增 [.github/workflows/ci.yml](../.github/workflows/ci.yml)：

- 所有 `push` 与 `pull_request` 触发；
- `pnpm install --frozen-lockfile` → `type` → `lint` → `test` → `build`；
- Node 24、pnpm 11.9.0，action 固定到 SHA。

[pages.yml](../.github/workflows/pages.yml) 的 pnpm 从 12.6.0 改为 11.9.0，避免与 `packageManager` 冲突。

### 2.5 编辑器接入

新增：

| 文件 | 作用 |
| --- | --- |
| [.vscode/extensions.json](../.vscode/extensions.json) | 推荐 `oxc.oxc-vscode`、`vitest.explorer`、Gradle、Java |
| [.vscode/settings.json](../.vscode/settings.json) | LF、保存去尾空格、关闭 Prettier/ESLint、排除构建产物 |
| [.vscode/tasks.json](../.vscode/tasks.json) | type/lint/test/build/check:env/android:apk/android:install |

**没有设置 `typescript.tsdk`**：本项目的 TypeScript 7.0.2 是原生编译器，`node_modules/typescript/lib` 里只有 `tsc.js`、`getExePath.js`、`version.cjs`，**没有 `tsserver.js`**。把它指给 VS Code 会让 IntelliSense 失效；因此编辑器继续用 VS Code 自带 TS，CLI 用 TS 7，两者的差异保留为已知事实。

### 2.6 行尾与属性

新增 [.gitattributes](../.gitattributes)：`* text=auto eol=lf`，Windows 批处理用 CRLF，图片/字体/JAR/APK 标为 binary。没有执行 `git add --renormalize .`，避免一次性制造大 diff。

---

## 三、新增脚本

| 脚本 | 用法 | 行为 |
| --- | --- | --- |
| [scripts/lib.mjs](../scripts/lib.mjs) | 被其他脚本导入 | 定位仓库根、解析 properties、查找 JDK/SDK/adb |
| [scripts/clean.mjs](../scripts/clean.mjs) | `pnpm clean` | 删除 `dist/` |
| [scripts/build.mjs](../scripts/build.mjs) | `pnpm build` | 设置 `NODE_ENV=production`，调用 rspack CLI，跨平台 |
| [scripts/android-apk.mjs](../scripts/android-apk.mjs) | `pnpm android:apk` / `node scripts/android-apk.mjs [--dry-run] [--java-home PATH]` | 解析 JDK，调用 `gradlew assembleDebug`，打印 APK 大小 |
| [scripts/android-install.mjs](../scripts/android-install.mjs) | `pnpm android:install` / `--dry-run` | 从 SDK 找 adb，`adb install -r` |
| [scripts/check-env.mjs](../scripts/check-env.mjs) | `pnpm check:env` / `--skip-android` / `--strict` | 检查 Node、pnpm、JDK、SDK、adb、设备、PATH 风险 |
| [scripts/setup-windows-env.ps1](../scripts/setup-windows-env.ps1) | `-Apply`、`-AddToPath` | 检测 JDK/SDK，写用户级环境变量；默认 dry-run |

JDK 解析顺序：`JAVA_HOME` → `JDK_HOME` → `android/local.properties` 的 `java.home` → `%USERPROFILE%\SoftwareDevelopment\Environment\Java\jdk*` → `C:\Program Files\Java\jdk*` → Adoptium。SDK 解析顺序：`ANDROID_HOME` → `ANDROID_SDK_ROOT` → `android/local.properties` 的 `sdk.dir` → `%LOCALAPPDATA%\Android\Sdk`。

`check-env` 的典型输出（本会话，沙箱禁止子进程管道）：

```text
[ok] Node 24.18.1
[ok] packageManager pnpm@11.9.0
[ok] Node satisfies engines.node (>=22.12.0)
[ok] JDK home: C:\Users\m1381\SoftwareDevelopment\Environment\Java\jdk-21
[warn] Cannot execute ...\java.exe in this environment (EPERM); verify manually
[ok] Android SDK: C:\Users\m1381\AppData\Local\Android\Sdk
[ok] platforms/android-36
[ok] build-tools: 35.0.0, 36.0.0
[ok] adb: ...\platform-tools\adb.exe
[warn] adb devices failed: ... EPERM
Environment is usable. 2 warning(s).
```

在普通终端（无沙箱）中，`java -version` 与 `adb devices` 这两项会变成 `[ok]`；`EPERM` 是本会话限制。当前 DSH 新进程已继承用户环境，Oracle javapath 已不在 PATH，因此不再出现相关 warning。

---

## 四、本机环境修复（已执行）

执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-windows-env.ps1 -Apply -AddToPath
```

结果：

- 用户级 `JAVA_HOME=C:\Users\m1381\SoftwareDevelopment\Environment\Java\jdk-21`
- 用户级 `ANDROID_HOME=C:\Users\m1381\AppData\Local\Android\Sdk`
- 用户 PATH 追加：
  - `...\Android\Sdk\platform-tools`
  - `...\Android\Sdk\cmdline-tools\latest\bin`
- 原值备份：`C:\Users\m1381\AppData\Local\chat-demo\env-backup-20261122-092644.json`

验证（当前 DSH 进程已继承用户环境）：

```text
& "$env:JAVA_HOME\bin\java.exe" -version → Java 21.0.8
sdkmanager --version                     → 19.0
adb devices                              → 列表为空（设备当前未连接）
```

### 如果当前 shell 看不到变量（Git Bash / 已打开的 Windows Terminal）

用户环境变量只影响**新启动的进程**；Windows Terminal、VS Code、Git Bash 的终端宿主会缓存启动时的环境。重开整个终端仍无效时，在当前 Git Bash 里临时导出：

```bash
export JAVA_HOME="C:/Users/m1381/SoftwareDevelopment/Environment/Java/jdk-21"
export ANDROID_HOME="C:/Users/m1381/AppData/Local/Android/Sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
pnpm check:env
```

这样当前 shell 的 `JAVA_HOME`、`ANDROID_HOME`、`sdkmanager`、`adb`、`java` 都会立即正确；但只对当前窗口有效。永久生效仍需重启终端宿主（必要时注销/重新登录）。

注意：

- **Oracle javapath 已不在机器 PATH**（2026-11-22 复核）；`sdkmanager`、`adb`、Gradle 都能正常工作。
- 机器 PATH 中 JDK 17 仍排在 JDK 21 之前：裸 `java` / `javac` 当前是 **17.0.8**，而 `JAVA_HOME` 指向 **21.0.8**。项目构建通过 `JAVA_HOME` 使用 21，不受影响；若希望裸 `java` 也是 21，需要管理员调整系统 PATH 顺序，或在 shell 里前置 `$JAVA_HOME/bin`。
- 当前无 Android 设备连接；`pnpm android:install` 需要先插上并授权 USB 调试。

---

## 五、验证记录

| 项目 | 命令 | 结果 |
| --- | --- | --- |
| 类型检查 | `node node_modules/typescript/bin/tsc -p tsconfig.json` | exit 0 |
| 单测 | `node node_modules/vitest/vitest.mjs run --pool=threads` | 11 文件 / 90 测试通过 |
| Lint | `node node_modules/oxlint/dist/cli.js src rspack.config.ts scripts` | 0 warning / 0 error（149 文件） |
| 构建 | `node scripts/build.mjs` | Rspack compiled successfully in 1.17s |
| Capacitor | `node node_modules/@capacitor/cli/bin/capacitor sync android` | 0.704s，1 个插件，isolated 布局通过 |
| Android 打包 | `node scripts/android-apk.mjs` | BUILD SUCCESSFUL in 25s，APK 6.09MB |
| 安装 dry-run | `node scripts/android-install.mjs --dry-run` | 解析到 adb 与 APK，未实际安装 |
| 环境检查 | `node scripts/check-env.mjs` | 0 blocking；2 warnings（沙箱 java/adb EPERM） |
| pnpm 版本 | `pnpm --version` | 11.9.0，与 `packageManager` 一致 |

> `--pool=threads` 只用于本会话沙箱绕开 fork 工作进程 `EPERM`；普通开发机/CI 用默认 `forks` 即可。Gradle 在 DSH 沙箱中访问 `~/.gradle` 需要完整权限，普通终端不需要额外权限；本次构建多数任务为 UP-TO-DATE，APK 未重写但打包链路成功。

---

## 六、日常命令

```powershell
pnpm check:env      # 先看环境
pnpm dev            # 开发服务器 :8090
pnpm type
pnpm test
pnpm lint
pnpm build          # 跨平台，无需 Git Bash
pnpm android:build  # 构建 + cap sync
pnpm android:apk    # 构建 + sync + Gradle
pnpm android:install
```

`pnpm android:apk` 仍然先跑 `pnpm android:build`，因此会同步 `dist/` 到 Android assets；单独跑 `node scripts/android-apk.mjs` 只打包，不再 sync。

---

## 七、仍未处理 / 已知缺口

1. **机器 PATH 顺序**：Oracle javapath 已移除；当前 JDK 17 在 JDK 21 之前，裸 `java`/`javac` 为 17.0.8。项目通过 `JAVA_HOME` 使用 21 构建，不影响；若需裸 `java` 为 21，调整系统 PATH 顺序（管理员）或在 shell 前置 `$JAVA_HOME/bin`。
2. **模拟器 / API 36 系统镜像**：本机仍只有物理设备（若连接，是 Android 14 / API 34）。targetSdk 36 的 edge-to-edge、预测性返回仍未在本机验证。
3. **Android 版本号**：`versionCode 1`、`versionName 1.0` 与 `package.json 0.1.2` 仍不一致；本次未做产品决策。
4. **格式化门禁**：`oxfmt` 在沙箱内 `spawn EPERM`，本次未跑全量格式化；CI 未加 `format --check`，避免把未验证的格式化差异带进流水线。
5. **TypeScript 编辑器差异**：CLI 是 TS 7 原生编译器（无 tsserver），VS Code 用自带 TS；未设置 `typescript.tsdk`。
6. **pnpm store 路径**：`pnpm store path` 仍报一个不存在的 workspace 路径；实际 store 在 `C:\Users\m1381\.pnpm-store`（995MB）与 `%LOCALAPPDATA%\pnpm\store\v11`（340MB）。清理前需人工核对。
7. **Git Bash 依赖**：本机 `pnpm` 仍全局配置 `scriptShell=C:\Git\bin\bash.exe`；新脚本已不依赖它，但其它简单脚本仍经它执行。可在本机 pnpm 配置中移除该 `scriptShell` 后再验证一遍。
8. **CI 未在远端跑过**：本次只做了本地等价验证；首次 push 后需看 Actions 结果。
9. **07 的数据层 P1 当时未动**：崩溃丢正文、归档丢会话设置、上游 v0.1.3 大图修复、孤儿 `read_link`、触屏操作可见性当时不属于本次工具链修复；已于 2026-11-22 后续会话实施，见 [09-data-layer-p1.md](09-data-layer-p1.md)。

---

## 八、回滚

```powershell
git restore package.json android/gradle.properties .github/workflows/pages.yml docs/README.md
git checkout -- .npmrc        # 恢复被删除的 .npmrc
# 新增文件按需删除：
Remove-Item -Recurse scripts, .vscode
Remove-Item .gitattributes, .github/workflows/ci.yml
```

环境变量回滚：读取备份 JSON 的 `javaHome` / `androidHome` / `path`，用 `[Environment]::SetEnvironmentVariable(<name>, <value>, 'User')` 写回；或直接删除 `JAVA_HOME`、`ANDROID_HOME` 两条用户变量。

APK 与 `dist/` 都是构建产物，已由 `.gitignore` 忽略；重新构建即可。
