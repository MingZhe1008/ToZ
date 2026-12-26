# ToZ for Mac

## 选择安装包

点击苹果菜单中的「关于本机」。芯片为 Apple M 系列时选文件名以 `-mac-arm64.dmg` 结尾的镜像，处理器为 Intel 时选 `-mac-x64.dmg`。打开镜像，将 ToZ 拖入 Applications 文件夹，推出镜像后从「应用程序」启动。

测试构建使用 ad hoc 本地签名，没有 Apple Developer ID 签名或公证。macOS 可能拦截下载的应用，登录项也可能无法生效。请核对来源及[验证记录](验证记录.md)中的 SHA-256，不要关闭系统安全保护。遇到未知开发者提示时，先阅读 [Apple 关于打开 Mac App 的说明](https://support.apple.com/zh-cn/guide/mac-help/mh40616/mac)。安装与受信任发行的区别见 [Electron 签名说明](https://www.electronjs.org/docs/latest/tutorial/code-signing)。

核对镜像可在「终端」中运行 `shasum -a 256`，在命令后留一个空格，将下载的 DMG 拖入终端窗口后按回车，与对应架构的摘要逐位比较。

## 使用

- 当前源码沿用 Windows v1.5.0 的玻璃工作台。主窗口左上为系统窗口按钮留出 88px，Z 标识、侧栏开关和搜索位于同一行。可用宽度低于 880 CSS px 时自动收起侧栏，恢复宽度后沿用原偏好。可用 ⌘ ⇧ S 切换侧栏。
- 默认列表，可切换三列看板、按日清单、跨日排期和周 / 月甘特图。任务详情保留任务记事本与足迹。设置的「通用」包含账号与同步，「外观」支持跟随系统与减少透明度，「高级选项」提供回收站和备份。Windows 独立记事本尚未移植。已下载的 1.2.0 镜像仍使用原页面。
- 选择离线使用或邮箱登录。主窗口使用系统窗口按钮和顶部菜单。用 ⌘ N 独立添加待办、⌘ K 搜索、⌘ , 打开设置，⌘ 1 / 2 / 3 分别切换今天、日历和甘特图。关闭主窗口可保留菜单栏，点击程序坞图标重新打开，⌘ Q 退出。正在编辑笔记时先处理草稿。
- 点击菜单栏图标（已发布版为勾形，开发版为单色 Z）查看今日未完成数和前五条标题，选择标题打开对应任务。浮窗可跨普通桌面显示、置顶、隐藏或开启鼠标穿透。使用 ⌥ ⌘ T 或菜单栏恢复交互。Mac 没有 Windows 专用的桌面底层辅助进程。
- 设置中的登录启动仅针对当前用户。若需批准，检查系统设置中的登录项。未登录时仍先显示欢迎窗口。
- 本机数据通常在 `~/Library/Application Support/ToZ/`，以设置页为准。离线库为 `v2/toz.sqlite`，账号库为 `accounts/<账号哈希>/v2/toz.sqlite`。会话使用 Electron safeStorage。设备间通过账号或完整 JSON 备份迁移，勿复制正在使用的数据库。首次上传笔记后其他设备也要使用支持新版协议的客户端。详见[任务记事本](任务记事本.md)和[云同步部署说明](云同步部署说明.md)。

## 在 GitHub Actions 获取双架构安装包

1. 打开 [ToZ macOS 构建列表](https://github.com/MingZhe1008/ToZ/actions/workflows/mac.yml)，按提交号选择构建。本次 1.5.0 工作台对应 [79c302d](https://github.com/MingZhe1008/ToZ/actions/runs/51879173347)，历史 1.2.0 对应 [262e9e8](https://github.com/MingZhe1008/ToZ/actions/runs/49551171755)。
2. 核对两个构建任务的结果。在 Artifacts 中选择所需的 ZIP，解压后可获得镜像和同名的 `.dmg.sha256` 校验文件。若产物已过期，可按下节从对应版本源码重新构建。重新构建的镜像应使用该次生成的摘要。

| 运行器 | ZIP 产物名 | 当前源码构建的镜像名称 |
| --- | --- | --- |
| `macos-15` | `ToZ-mac-arm64` | `ToZ-1.5.0-mac-arm64.dmg` |
| `macos-15-intel` | `ToZ-mac-x64` | `ToZ-1.5.0-mac-x64.dmg` |

## 本机打包和验证

在目标架构的 macOS 上安装 Node.js 24 和 Xcode 命令行工具，使用对应架构的 Node 进程运行。两种架构分别构建。

```bash
uname -m
node -p process.arch
npm ci --ignore-scripts --replace-registry-host=always
npm run test:mac
npm run build:mac
shasum -a 256 -c "dist/ToZ-$(node -p 'require("./package.json").version')-mac-$(node -p process.arch).dmg.sha256"
```

前两条命令在 Apple Silicon 上应分别输出 `arm64`、`arm64`，在 Intel 上应分别输出 `x86_64`、`x64`。最后一条命令在仓库根目录执行，因为校验文件中的路径包含 `dist/`。从 GitHub 下载的镜像可按上面的拖入终端方法单独核对。

`scripts/build-mac.sh` 生成图标，使用独立的 `electron-builder.mac.json`，检查 Mach-O 架构和版本、本地签名及镜像完整性。产物和摘要在 `dist/`。已构建过其他架构时，先在独立检出目录按目标架构安装依赖。

[构建工作流](../.github/workflows/mac.yml)在 develop 推送涉及 Mac 专属模块、打包配置、脚本或工作流时触发，分别使用 Apple Silicon 和 Intel 运行器。构建产物保留 14 天。两台机器分别用打包后的应用在隔离目录执行 `--mac-ui-test` 与 `--notebook-test`。镜像上传与交互检查分开，实际通过范围按[验证记录](验证记录.md)核对。
