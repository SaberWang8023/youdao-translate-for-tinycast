# 有道翻译 · Tinycast 原生插件

在启动器中打开 **Translate**。有原文参数或选区时自动翻译，否则在搜索栏输入或粘贴，按回车翻译。译文、词典释义和网络释义可以逐行复制。翻译失败时可重试，也可以直接修改原文。

| 操作 | 快捷键 |
| --- | --- |
| 翻译、重试或复制当前译文 | ↩ |
| 编辑多行原文、选择语对或中英快捷互译 | ⌘E |
| 保存并返回草稿，等待手动提交 | ⌘↩ |
| 朗读当前译文、朗读原文 | ⌘L、⌘⇧L |
| 停止朗读 | ⌃. |
| 清空草稿、打开词典等操作 | ⌘K |

## 运行条件

[0.23.0 正式版](https://github.com/abue-ammar/tinycast/releases/tag/v0.23.0) 已移除 Raycast 运行时。[本地扩展扫描](https://github.com/abue-ammar/tinycast/blob/v0.23.0/Tinycast/Features/Extensions/Service/ExtensionBundle.swift#L41-L54) 仅在 Debug 构建开放。此版本的本地运行方式是用 **Tinycast Dev** 加载原生插件，正式版可用快速链接调用它。两者拥有独立的设置、钥匙串和系统权限。

1. 准备 Xcode 27、Swift 6.4 和 macOS 26 或更高版本。从 [Tinycast v0.23.0](https://github.com/abue-ammar/tinycast/tree/v0.23.0) 按[官方说明](https://github.com/abue-ammar/tinycast/blob/v0.23.0/docs/development.md)构建并运行 Tinycast Dev。
2. 在本仓库执行 `Scripts/install.sh`。脚本生成本机架构的插件，检查签名后复制到 Tinycast Dev 的开发目录。已有同名插件时，脚本先在开发版数据目录备份旧包并打印路径。
3. 在 Tinycast Dev 的扩展设置中开启 `Enable Extensions` 和 `Run bundles from the developer folder`。这个选项会运行开发目录下的本地插件，请只放入可信的包。安装后重新打开扩展设置或重启开发版。
4. 在[有道智云](https://ai.youdao.com/console/)为应用绑定文本翻译服务。在扩展设置里填写应用 ID 和密钥。宿主把密钥保存在钥匙串。可在同一处开启注释清理、关闭默认启用的驼峰拆词。

### 用 F18 翻译

1. 如果 Tinycast 正式版的「有道翻译选中文字」快速链接已绑定 F18，先在正式版「设置 → 快速链接」中解除绑定。保留链接即可。
2. 打开 **Tinycast Dev → 设置 → 扩展 → 命令**，给有道翻译的 **Translate** 绑定 F18。使用时保持 Tinycast Dev 运行。
3. 在 **Tinycast Dev → 设置 → 权限** 中授予辅助功能权限（部分系统显示为「系统与 App 保护覆盖」），允许它读取目标应用的选区。正式版的权限不与开发版共享。未授权或目标应用没有提供选区时，仍可手动输入。

按 F18 时，有选中文字就直接翻译。没有选中或只选中空白时，输入原文后按回车翻译。

如果要从正式版启动，可以保留快速链接 `tinycast-dev://extension-command/youdao-translate/translate`。首次打开可能需要[确认链接](https://github.com/abue-ammar/tinycast/blob/v0.23.0/docs/features/deeplinks.md)。不要给 F18 绑定带 `?fallbackText={selection}` 的链接。Tinycast 0.23.0 [要求该占位符必须有选区](https://github.com/abue-ammar/tinycast/blob/v0.23.0/Tinycast/Features/Quicklinks/UI/QuicklinkCoordinator.swift#L200-L211)，否则会在插件启动前提示「无法获取所选文本」。

## 开发和验证

```sh
Scripts/prepare.sh
swift test
Scripts/pack.sh
codesign --verify --strict .build/youdao-translate.tcext
```

构建脚本从就近的 Tinycast 仓库取用固定提交 `9c27be6a310f152c0755c6a8c05a96df4e575739` 中的协议定义和管道读写代码。可用环境变量 `TINYCAST_REPO` 指定本地仓库。找不到提交时脚本从 GitHub 获取。生成的依赖及上游许可证位于 `Vendor/`，不提交到版本库。原项目保留 MIT 许可声明，构建使用的 [Tinycast 代码](https://github.com/abue-ammar/tinycast/blob/v0.23.0/LICENSE) 采用 AGPL-3.0 或更高版本。

- [进程入口](Sources/Translate/Entry.swift) 通过标准输入输出收发 Tinycast 1.0 协议消息。打包时校验清单并写入协议版本。
- [命令](Sources/Translate/Command.swift) 处理选区、搜索、表单、取消和宿主调用。[界面](Sources/Translate/Views.swift) 由 Tinycast 原生绘制。
- [翻译](Sources/Translate/Translation.swift) 使用[有道 v3 签名](https://ai.youdao.com/DOCSIRMA/html/trans/api/wbfy/index.html)和 HTTPS 表单请求，超时 15 秒。只在插件数据目录持久化语言设置。
- 自动化测试使用模拟响应和朗读记录器，不需要密钥。实机复验可选中 Good morning 启动翻译，确认出现“早上好”，再编辑多行原文、保存、翻译和复制。

回退插件时，退出 Tinycast Dev，把安装脚本打印的备份包移回开发目录。如需恢复旧快捷键，先在 Tinycast Dev 解除 F18 绑定，再把 F18 绑回正式版原来的快速链接。旧版代码保留在提交 `73ae57d`，依赖支持 Raycast 的旧宿主。

原版基于 tiancheng92 的 [Raycast 有道翻译扩展](https://github.com/raycast/extensions/tree/886cbd73fe377ad1d8f0c17083e6cd4c96748a33/extensions/youdao-translate)。
