# 有道翻译

在 Raycast 和 Tinycast 中使用有道翻译，支持 111 种语言。

本项目基于 [Raycast 有道翻译扩展](https://github.com/raycast/extensions/tree/886cbd73fe377ad1d8f0c17083e6cd4c96748a33/extensions/youdao-translate)，原扩展作者为 `tiancheng92`。

![youdao_translate_form](./images/form.jpg)
![youdao_translate_result](./images/result.jpg)

## 翻译选中的文字

先在原应用中选中文字，再打开 `Translate` 命令。文字会填入 `Content`，可以直接编辑，再按 `⌘↩` 翻译。没有选区时可以手动输入。

### Tinycast

允许 Tinycast 使用 macOS 的辅助功能权限。如果某个应用通过普通命令读不到选区，可以在 Tinycast 的 Quicklinks 中新建下面的链接并绑定快捷键。Tinycast 会在打开翻译界面前读取选区，必要时尝试模拟复制。

```text
tinycast://extensions/tiancheng92/youdao-translate/youdao_translate?fallbackText={selection}
```
