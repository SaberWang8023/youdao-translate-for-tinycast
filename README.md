# 有道翻译 · Tinycast

在[有道智云控制台](https://ai.youdao.com/console/)为应用绑定文本翻译服务，把应用 ID 和应用密钥填入扩展设置。

选中文字后打开 `Translate`。也可以直接输入或粘贴，按 `↩` 翻译，再按 `↩` 复制。改译时直接修改搜索栏。编辑多行原文或切换语言请按 `⌘E`，用 `⌘↩` 保存。

用 `⌘L` 朗读译文，`⌘⇧L` 朗读原文，`⌃.` 停止。翻译代码时，可在扩展设置里调整拆词和注释清理。

## Tinycast 快捷键

在 macOS 中授予 Tinycast 辅助功能权限，再为 `Translate` 录制快捷键。旧的「翻译选区」快捷键可改绑到这里。

如果某个应用读不到选区，可用这条 Quicklink 让 Tinycast 在启动前读取选区，必要时尝试模拟复制。

```text
tinycast://extensions/saber/youdao-translate-4-tinycast/youdao_translate?fallbackText={selection}
```

## 开发说明

本项目仅支持 Tinycast。Tinycast 在运行时提供 `@raycast/api` 和 `fetch`，从 GitHub 安装时使用 `ray build` 构建扩展。开发时无需安装 Raycast 应用。

基于 `tiancheng92` 的 [Raycast 有道翻译扩展](https://github.com/raycast/extensions/tree/886cbd73fe377ad1d8f0c17083e6cd4c96748a33/extensions/youdao-translate)。
