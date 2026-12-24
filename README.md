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

### 从正式版启动

在正式版里创建以下两条快速链接，保留已有选区快捷键时直接修改原链接地址。

| 名称 | 地址 |
| --- | --- |
| Translate · 有道翻译 | `tinycast-dev://extension-command/youdao-translate/translate` |
| 有道翻译选中文字 | `tinycast-dev://extension-command/youdao-translate/translate?fallbackText={selection}` |

第二条由正式版读取选区，需要正式版的辅助功能权限。未选中文字时请使用第一条。使用开发版本身读取选区时，需单独为 Tinycast Dev 授权。跨应用调用会经过 [Tinycast 的链接确认](https://github.com/abue-ammar/tinycast/blob/v0.23.0/docs/features/deeplinks.md)。不同原文可能分别弹出确认框。对敏感信息请勿使用选区链接，原文会作为链接参数交给系统，并在翻译时发送给有道。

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

回退插件时，退出 Tinycast Dev，把安装脚本打印的备份包移回开发目录。移除双进程入口时，删除新增快速链接并还原原选区链接。旧版代码保留在提交 `73ae57d`，依赖支持 Raycast 的旧宿主。

原版基于 tiancheng92 的 [Raycast 有道翻译扩展](https://github.com/raycast/extensions/tree/886cbd73fe377ad1d8f0c17083e6cd4c96748a33/extensions/youdao-translate)。
