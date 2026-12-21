# youdao translate 4 tinycast

在 Raycast 和 Tinycast 中使用有道翻译，支持 111 种语言。

本项目基于 [Raycast 有道翻译扩展](https://github.com/raycast/extensions/tree/886cbd73fe377ad1d8f0c17083e6cd4c96748a33/extensions/youdao-translate)，原扩展作者为 `tiancheng92`。

## 使用

- 打开 `Translate` 命令后，输入、粘贴文字，或使用从原应用读取的选区，按 `↩` 翻译。
- 按 `⌘E` 编辑多行原文或选择源语言、目标语言。按 `⌘↩` 保存，回到主界面后按 `↩` 翻译。
- 在结果页按 `⌘L` 朗读译文，按 `⌘⇧L` 朗读原文，按 `⌃.` 停止。朗读使用 macOS 语音，按有道识别出的语言选择声音。

### Tinycast

允许 Tinycast 使用 macOS 的辅助功能权限。如果某个应用通过普通命令读不到选区，可以在 Tinycast 的 Quicklinks 中新建下面的链接并绑定快捷键。Tinycast 会在打开翻译界面前读取选区，必要时尝试模拟复制。

```text
tinycast://extensions/saber/youdao-translate-4-tinycast/youdao_translate?fallbackText={selection}
```
