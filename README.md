# youdao translate 4 tinycast

在 Raycast 和 Tinycast 中使用有道翻译，支持 111 种语言。

本项目基于 [Raycast 有道翻译扩展](https://github.com/raycast/extensions/tree/886cbd73fe377ad1d8f0c17083e6cd4c96748a33/extensions/youdao-translate)，原扩展作者为 `tiancheng92`。

## 首次配置

安装扩展后，在扩展设置中填入已绑定文本翻译服务的应用 ID 和应用密钥。 [有道智云控制台](https://ai.youdao.com/console/)

## 使用

- 打开 `Translate` 命令后，输入、粘贴文字，或使用从原应用读取的选区，按 `↩` 翻译。
- 按 `⌘E` 编辑多行原文或更改翻译模式。选择「中英快捷互译」后，以汉字为主的文字译成英文，其他文字由有道识别源语言后译成简体中文。选择「自定义语言」可以指定源语言和目标语言。按 `⌘↩` 保存，再按 `↩` 翻译。下次打开时会沿用语言设置。
- 单独翻译 `getSelectedText` 或 `URLSession` 时，按 `get selected text` 或 `URL session` 发送给有道。可在扩展设置里关闭「拆分驼峰标识符」。
- 翻译代码注释时，可以在扩展设置里开启「移除代码注释标记」，翻译前会清理 `//`、`/*` 等标记。
- 在结果页按 `↩` 复制。如果翻译失败，结果页会显示常见错误的中文提示和有道错误码，支持重试或返回编辑。
- 在结果页按 `⌘L` 朗读译文，按 `⌘⇧L` 朗读原文，按 `⌃.` 停止。朗读使用 macOS 语音，按有道识别出的语言选择声音。

### Tinycast 双击 `⌥` 翻译选区

1. 允许 Tinycast 使用 macOS 的辅助功能权限。
2. 在 Tinycast 的扩展设置里找到「翻译选区」，点击它的快捷键录制框并双击 `⌥`。按你习惯使用的左侧或右侧 `⌥` 录制。
3. 在其他应用中选中文字，双击刚录制的 `⌥`。选区原文会回填到搜索栏，译文显示在同一页。多行选区在搜索栏里合并为一行，翻译和 `⌘E` 编辑时保留换行。没有读到选区时，会打开输入界面供你输入或粘贴。

要改译选区原文，可以直接修改结果页搜索栏，再按 `↩` 翻译。

如果某个应用的选区读不到，可以把下方链接添加为 Tinycast Quicklink，将双击 `⌥` 改绑到这条 Quicklink。Tinycast 会在打开翻译界面前读取选区，必要时尝试模拟复制。

```text
tinycast://extensions/saber/youdao-translate-4-tinycast/translate_selection?fallbackText={selection}
```
