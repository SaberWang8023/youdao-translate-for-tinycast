import Foundation
import Testing
import TinycastProtocol

@testable import Translate

private let preferences = Preferences(["app-key": .text("sample"), "app-secret": .text("fixture")])

private func clean(_ value: String) throws -> Query {
    try Query(value, settings: .init(), preferences: Preferences(["handle-annotation": .bool(true)]))
}

@Test("清单声明唯一命令、权限、必填凭据和 111 种语言")
func manifest() throws {
    let root = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent()
    let manifest = try ExtensionManifest.validated(
        from: Data(contentsOf: root.appending(path: "extension.json")))
    #expect(manifest.api == nil)
    #expect(manifest.commands.map(\.name) == ["translate"])
    #expect(manifest.commands.first?.arguments?.first?.name == "text")
    #expect(manifest.commands.first?.arguments?.contains(where: \.isRequired) == false)
    #expect(manifest.permissions == [.network, .accessibility])
    #expect(manifest.preferences.filter(\.isRequired).map(\.kind) == [.text, .secret])
    #expect(manifest.preferences.last?.defaultValue == .bool(true))
    #expect(Set(Languages.codes).count == 112)
    #expect(Languages.codes.contains("auto"))
}

@Test("注释清理保留正文、空行、网址和不完整的区块")
func comments() throws {
    for (text, expected) in [
        ("  /// 开始\r\n\t//! 第二行\r// 结束", "开始\n第二行\n结束"),
        ("// https://a/b", "https://a/b"),
        ("/* abc // def */", "abc // def"),
        ("/* * item */", "* item"),
        ("/** hi */", "hi"),
        ("/**\r\n * one\r\n *\r\n * two\r\n */", "one\n\ntwo"),
        ("/* a */\n * 普通正文\n/* b */", "a\n * 普通正文\nb"),
        ("/**\n * // 示例\n * https://example.com\n */", "// 示例\nhttps://example.com"),
        (
            " // one\n  \n\t//! two\n\n/// three\u{2028}// four\nhttps://a/b",
            "one\n  \ntwo\n\nthree\u{2028}// four\nhttps://a/b"
        ),
    ] {
        #expect(try clean(text).source == expected)
    }
    for text in [
        "https://example.org/x//y", "x // y /* z */", "a//b", "/* start", "end */", "a\n * b",
        "/* " + String(repeating: " ", count: 60_000) + "x", "/" + String(repeating: "*", count: 60_000) + "x",
        String(repeating: "/* 未闭合\n", count: 5000) + "x",
    ] {
        #expect(try clean(text).source == text)
    }
    let lines = Array(repeating: "https://a/b//c", count: 5000)
    #expect(try clean(lines.map { "// " + $0 }.joined(separator: "\n")).text == lines.joined(separator: "\n"))
    for empty in ["/**/", "// ", "  "] {
        #expect(throws: TranslationError.self) { try clean(empty) }
    }
}

@Test("仅拆单个标识符，保留缩写及自定义语对")
func identifiers() throws {
    let settings = LanguageSettings(from: "fr", to: "ja")
    let request = try Query("URLSession", settings: settings, preferences: preferences)
    #expect(request.source == "URLSession")
    #expect(request.text == "URL session")
    #expect(request.from == "fr" && request.to == "ja")
    #expect(try clean("// getSelectedText").text == "get selected text")
    #expect(try clean("use getSelectedText").text == "use getSelectedText")
    #expect(
        try Query("// getSelectedText", settings: settings, preferences: preferences).text
            == "// getSelectedText")
    let unsplit = Preferences(["split-camel-case": .bool(false)])
    #expect(try Query("getSelectedText", settings: settings, preferences: unsplit).text == "getSelectedText")
}

@Test("中英互译识别汉字和其他文字的边界")
func directions() {
    let settings = LanguageSettings(bilingual: true)
    for phrase in ["翻译 API", "𠮷", "abc中文def"] {
        #expect(settings.direction(phrase) == ("zh-CHS", "en"))
    }
    for phrase in ["Hello", "日本語です", "한국 漢字", "a𠮷b", "a中b文c", "123"] {
        #expect(settings.direction(phrase) == ("auto", "zh-CHS"))
    }
}

@Test("签名请求只发送一次编码的表单，网址和表单均不包含明文密钥")
func request() throws {
    let text = "a&b=c + 100% #?\n中文🙂"
    let query = try Query(text, settings: .init(), preferences: preferences)
    let req = try query.request(preferences, salt: "salt", now: Date(timeIntervalSince1970: 100))
    #expect(req.url?.absoluteString == "https://openapi.youdao.com/api")
    #expect(req.timeoutInterval == 15 && req.httpMethod == "POST")
    #expect(Translation.session.configuration.timeoutIntervalForResource == 15)
    let body = String(decoding: try #require(req.httpBody), as: UTF8.self)
    #expect(!body.contains("fixture") && !body.contains("+"))
    let items = try #require(URLComponents(string: "?" + body)?.queryItems)
    #expect(items.first { $0.name == "q" }?.value == text)
    #expect(items.first { $0.name == "signType" }?.value == "v3")
    #expect(
        items.first { $0.name == "sign" }?.value
            == "3d73b7fd43793ac104ca8314c068bb136b572fa37ec3a041b13921dc7aa21f0e")
    #expect(throws: TranslationError.self) { try query.request(Preferences([:])) }
}

@Test("区分业务错误、无效响应和空译文")
func errors() throws {
    let query = try clean("hello")
    for (json, fragment) in [
        (#"{"errorCode":108}"#, "应用 ID"),
        (#"{"errorCode":"411"}"#, "频繁"),
        (#"{"errorCode":"999"}"#, "999"),
        ("null", "无效响应"),
        (#"{"errorCode":0,"translation":[" ",null]}"#, "没有返回译文"),
    ] {
        do {
            _ = try Translation(Data(json.utf8), query: query)
            Issue.record("意外接受无效响应")
        } catch { #expect(error.localizedDescription.contains(fragment)) }
    }
}

@Test("词典、网络释义和逐行复制")
func results() throws {
    let json = #"""
        {"errorCode":0,"translation":["测试","检验"],"l":"en2zh-CHS","basic":{"phonetic":"test","explains":["测验"]},
         "web":[{},{"key":"test case","value":["测试用例","测试案例"]}],"webdict":{"url":"http://dict.youdao.com/test"}}
        """#
    let result = try Translation(Data(json.utf8), query: clean("test"))
    #expect(result.url?.scheme == "https")
    let view = CommandView(draft: "test", settings: .init(), phase: .ready(result), speaking: true, search: nil)
    guard case .list(let list) = view.ui else {
        Issue.record("缺少译文列表")
        return
    }
    let rows = list.sections.flatMap(\.items)
    #expect(rows.map(\.title) == ["测试 / 检验", "测验", "测试用例 / 测试案例"])
    #expect(rows.first?.subtitle == "[test]")
    #expect(rows.last?.subtitle == "test case")
    #expect(rows.map { view.copies[$0.id] } == ["测试\n检验", "测验", "测试用例\n测试案例"])
    #expect(rows.first?.actions.compactMap(\.shortcut).map(\.key) == ["l", "l", ".", "e"])
    #expect(CommandView.markdown("*标题*\n<详情>") == "\\*标题\\*  \n\\<详情\\>")
}

@Test("长文本签名按 UTF-16 计数并正确处理 emoji 截断")
func unicodeSigning() {
    #expect(Query.signingInput("Hello 🙂 this is a longer test with an emoji.") == "Hello 🙂 t45 an emoji.")
    #expect(
        Query.signingInput("123456789🙂 never mind data longer than twenty characters")
            == "123456789?57characters")
    #expect(Query.signingInput("More than twenty letters 123456789🙂123456789") == "More than 45?123456789")
    #expect(Query.signingInput(String(repeating: "🙂", count: 10)) == String(repeating: "🙂", count: 10))
}
