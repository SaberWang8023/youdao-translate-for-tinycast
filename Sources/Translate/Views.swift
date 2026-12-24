import Foundation
import TinycastProtocol

enum Phase {
    case draft, loading
    case failed(String)
    case ready(Translation)
}

struct CommandView {
    typealias Action = ExtensionUI.Action
    typealias List = ExtensionUI.List
    typealias Form = ExtensionUI.Form

    let ui: ExtensionUI
    var preview: String?
    var copies: [String: String] = [:]

    static let edit = Action(id: "edit", title: "编辑原文和语言", shortcut: .init(key: "e", modifiers: [.command]))

    init(draft: String, settings: LanguageSettings, phase: Phase, speaking: Bool, search: String?) {
        var items: [List.Section] = []
        var loading = false
        var text: String?
        var values: [String: String] = [:]
        let hasText = !draft.allSatisfy(\.isWhitespace)
        switch phase {
        case .draft:
            var actions = [Action(id: "translate", title: "翻译"), Self.edit]
            if hasText {
                actions.append(Action(id: "clear", title: "清空原文"))
                text = draft
            }
            items = [
                .init(items: [
                    .init(
                        id: "draft", title: hasText ? "原文" : "输入要翻译的文字",
                        subtitle: settings.title, actions: actions)
                ])
            ]
        case .loading:
            loading = true
            items = [.init(items: [.init(id: "loading", title: "正在翻译…", actions: [Self.edit])])]
        case .failed(let message):
            text = message
            items = [
                .init(items: [
                    .init(
                        id: "error", title: "翻译失败",
                        actions: [
                            .init(id: "retry", title: "重试"), Self.edit,
                            .init(id: "settings", title: "扩展设置"),
                        ])
                ])
            ]
        case .ready(let result):
            func row(_ id: String, _ lines: [String], subtitle: String? = nil) -> List.Item {
                values[id] = lines.joined(separator: "\n")
                var actions = [
                    Action(id: "copy-\(id)", title: "复制译文"),
                    Action(id: "read-\(id)", title: "朗读译文", shortcut: .init(key: "l", modifiers: [.command])),
                    Action(
                        id: "source", title: "朗读原文", shortcut: .init(key: "l", modifiers: [.command, .shift])),
                ]
                if speaking {
                    actions.append(
                        .init(id: "stop", title: "停止朗读", shortcut: .init(key: ".", modifiers: [.control])))
                }
                if result.url != nil { actions.append(.init(id: "open", title: "打开有道词典")) }
                actions.append(Self.edit)
                return .init(
                    id: id, title: lines.joined(separator: " / "), subtitle: subtitle, actions: actions)
            }
            let direction = "\(Languages.title(result.from)) → \(Languages.title(result.to))"
            let main = row("main", result.lines, subtitle: result.phonetic.map { "[\($0)]" })
            items.append(.init(title: "译文", subtitle: direction, items: [main]))
            if !result.explanations.isEmpty {
                items.append(
                    .init(
                        title: "词典释义",
                        items: result.explanations.enumerated().map {
                            row("basic-\($0.offset)", [$0.element])
                        }))
            }
            if !result.web.isEmpty {
                items.append(
                    .init(
                        title: "网络释义",
                        items: result.web.enumerated().map {
                            row("web-\($0.offset)", $0.element.lines, subtitle: $0.element.key)
                        }))
            }
            if items.count == 1 { text = values["main"] }
        }
        preview = text
        copies = values
        ui = .list(
            .init(
                sections: items, isLoading: loading, handlesSearch: true,
                searchPlaceholder: hasText ? "输入新文字替换原文" : "输入或粘贴要翻译的文字",
                showsPreview: text != nil, controls: search.map { .init(searchText: $0) }))
    }

    static func markdown(_ value: String) -> String {
        let special = Set("\\*_{}[]()#+.!<>|~-\u{60}")
        return value.map { c in
            if c.isNewline { return "  \n" }
            return special.contains(c) ? "\\\(c)" : String(c)
        }.joined()
    }

    static let options = Languages.codes.map { Form.Option(value: $0, title: Languages.title($0)) }

    static func editor(_ text: String, _ settings: LanguageSettings) -> ExtensionUI {
        var fields: [Form.Field] = [
            .init(id: "text", title: "原文", kind: .textArea(value: text, placeholder: "输入或粘贴多行文字")),
            .init(
                id: "mode", title: "翻译模式",
                kind: .dropdown(
                    options: [
                        .init(value: "custom", title: "自定义语言"), .init(value: "zh-en", title: "中英快捷互译"),
                    ], value: settings.bilingual ? "zh-en" : "custom"), events: [.change]),
        ]
        if !settings.bilingual {
            fields.append(
                .init(
                    id: "from", title: "原文语言", kind: .dropdown(options: options, value: settings.from),
                    events: [.change]))
            fields.append(
                .init(
                    id: "to", title: "目标语言", kind: .dropdown(options: options, value: settings.to),
                    events: [.change]))
        }
        return .form(.init(fields: fields, actions: [.init(id: "save", title: "保存")]))
    }
}
