# 哥伦比娅跨端客户端

Android、Windows 和浏览器共用版本号、角色资料格式及长期记忆交换格式。三个客户端均支持离线互动、接入模型、图片聊天与本机记忆。Android 的系统悬浮窗和 Windows 的托盘、区域截图按各自系统实现。

[下载 1.18 安装包和便携包](https://github.com/nameyygu/columbina-pet/releases/tag/clients-v1.18)

| 平台 | 运行条件 | 开始使用 |
| --- | --- | --- |
| Android | Android 9 或更高 | 安装签名 APK。已有同签名正式版可覆盖升级。 |
| Windows | Windows 10 / 11 x64 | 完整解压 Windows ZIP，双击「哥伦比娅.exe」。 |
| Web | Node.js 24 或更高，支持 IndexedDB 和 Web Crypto 的浏览器 | 解压 Web ZIP，运行 `node server.js`，打开 `http://127.0.0.1:8787/`。 |

### 在设备间迁移记忆

在旧设备的「长期记忆」页导出 JSON，在新设备的同一页导入。导入按文本合并，任意一端置顶的条目会继续置顶，重复导入不会重复添加。文件是明文，只携带记忆文本和置顶状态。聊天日志、称呼、截图、API 密钥及设备权限分别由所在设备管理。1.17 及更早版本需要先升级到带有导出入口的版本。

### 人设和剧情

公开安装包采用月牙示例外观和通用对话。完整角色卡、外观描述、行文风格及本地话术存放在 `shared/persona.enc`。该包使用 AES-256-GCM，密钥由维护者单独保管。代码遵循仓库 MIT 许可，角色资料、密文所含内容和外部角色美术的权利属于各自权利人。

三个客户端均支持在本机加载人设与剧情。持有密钥时，在自己的电脑上为当前进程设置 `COLUMBINA_PROFILE_KEY`（64 位十六进制），在 `clients` 目录运行以下命令。输出文件包含明文，请保存在私人目录。

```sh
node shared/persona.js unlock /path/to/private/profile.json
```

将 `profile.json` 放入下表的配置目录。自备剧情库使用同一目录下的 `story/index.json` 和 `story/cards/<id>.json`。重启客户端后生效。持有旧版本本地剧情资料时，可以直接复制整个 `story` 目录。运行时只读取匹配的剧情卡，模型对话会将选中的内容发给所选服务商。

| 客户端 | 配置目录 |
| --- | --- |
| Android 正式版 | 应用专属目录 `Android/data/cn.moon.pet.columbina/files/config/`，调试包的包名带 `.test` |
| Windows 便携版 | 解压目录的 `resources/app/config/` |
| Web | `server.js` 同级的 `config/` |

### 从源码构建

克隆整个仓库。以下命令从仓库根目录执行，三个项目均需要 Node.js 24。版本由 `clients/release.json` 管理。

| 目标 | 额外工具 | 命令 |
| --- | --- | --- |
| Android | JDK 21、Android SDK 36 | 在 `clients/android` 运行 `./gradlew :app:assembleDebug`，Windows 使用 `.\gradlew.bat :app:assembleDebug` |
| Windows | Windows x64、Python 3.11+、.NET Framework 4.x 的 csc | 在 `clients/windows` 运行 `py build.py --electron <官方压缩包路径>` |
| Web | 直接运行只需 Node.js；打 ZIP 需要 Python 3.11+ | 在 `clients/web` 运行 `npm start`，测试用 `npm test`，打包用 `python build.py` |

Windows 构建校验 Electron v43.3.0 的 win32-x64 官方 ZIP，支持使用已下载的 Electron 缓存。Windows 与 Web 便携包输出到各自的 `dist/`。Android 发布版用 `:app:assembleRelease`；签名读取当前进程的 `MOON_STORE` 和 `MOON_PASS`，别名为 `moon`。[Electron 官方归档](https://github.com/electron/electron/releases/tag/v43.3.0)

维护者本地完整构建还可以设置以下环境变量，产物可直接离线使用这些资料。

| 变量 | 用途 |
| --- | --- |
| `COLUMBINA_PROFILE_KEY` | 在构建时解开人设包并装入本地制品。此模式的制品含人设明文。 |
| `COLUMBINA_CONTENT` | 指定含 `story/` 的本地目录。每张卡通过校验后才会进入本地制品。 |
| `COLUMBINA_ART` | 指向旧 Android 项目的 `app/src/main` 或相同结构的自备素材目录，读取动画、表情、应用图标及可选截图参考图。 |

公开打包时使用未设置这三个变量的进程。Web 和 Windows 在新建的临时目录打包。旧的运行配置、会话和导出文件只留在原安装目录。旧版桌面插件的文档和安装方法见[仓库首页](../README.md)。
