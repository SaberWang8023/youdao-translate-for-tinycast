import Foundation
import Testing
import TinycastProtocol

@testable import Translate

@MainActor
private final class Recorder: SpeechPlayback {
    var didFinish: (() -> Void)?
    var last: (text: String, language: String)?
    var speaking: Bool { last != nil }
    func speak(_ text: String, language: String) { last = (text, language) }
    func stop() { last = nil }
}

@MainActor
private final class Host {
    let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
    var messages: [ExtensionWire.ToMainApp] = []
    let speech = Recorder()
    var command: Command!
    var renders: [ExtensionWire.Render] {
        messages.compactMap { if case .render(let r) = $0 { r } else { nil } }
    }
    var calls: [ExtensionWire.HostCall] {
        messages.compactMap { if case .request(let r) = $0 { r.call } else { nil } }
    }

    func launch(
        _ text: String? = nil,
        fetch: @escaping Command.Fetch = { text, settings, prefs in
            try Translation(
                Data(#"{"errorCode":"0","translation":["你好","您好"],"l":"en2zh-CHS"}"#.utf8),
                query: Query(text, settings: settings, preferences: prefs))
        }
    ) {
        let start = ExtensionWire.Start(
            api: .current, command: "translate", reason: .user,
            preferences: [:], dataFolder: folder, locale: "zh-CN", appearance: .dark,
            arguments: text.map { ["text": $0] })
        command = Command(start, fetch: fetch, speech: speech) { [weak self] in self?.messages.append($0) }
    }

    func event(_ input: ExtensionWire.Input, revision: Int? = nil) {
        let frame = renders.last
        command.receive(
            .event(
                .init(
                    revision: revision ?? frame?.revision ?? 0, input: input,
                    screenToken: frame?.screenToken, actionToken: UUID())))
    }

    func waitForRow(_ id: String) async throws {
        let deadline = ContinuousClock.now + .seconds(3)
        while ContinuousClock.now < deadline {
            if case .list(let list) = renders.last?.ui, list.sections.first?.items.first?.id == id { return }
            try await Task.sleep(for: .milliseconds(2))
        }
        throw TranslationError("等待 \(id) 超时")
    }
}

@Test("显式参数优先，选区回显保留多行，复制和朗读使用未转义的内容")
@MainActor func actions() async throws {
    let host = Host()
    host.launch("hello\nworld")
    #expect(host.calls.isEmpty)
    host.event(.search(text: "hello world"))
    try await host.waitForRow("main")
    host.event(.action("copy-main"))
    #expect(host.calls.last == .copy(text: "你好\n您好"))
    host.event(.action("read-main"))
    #expect(host.speech.last?.text == "你好\n您好" && host.speech.last?.language == "zh-CHS")
    host.event(.action("source"))
    #expect(host.speech.last?.text == "hello\nworld" && host.speech.last?.language == "en")
    host.event(.action("stop"))
    #expect(!host.speech.speaking)
    host.event(.action("read-main"))
    host.command.receive(.stop(.init(reason: .closed)))
    #expect(!host.speech.speaking)
    #expect(Speech.locales("zh-CHT") == ["zh-TW", "zh-HK"])
    #expect(Speech.locales("en") == ["en-US", "en-GB"])
}

@Test("无选区、仅空白或无读取权限时，显示输入框并等待回车")
@MainActor func manualTranslation() async throws {
    let results: [Result<ExtensionWire.Value?, ExtensionWire.HostCallError>] = [
        .success(nil), .success(.text("")), .success(.text(" \n\t")), .failure(.permissionOff),
    ]
    for result in results {
        let host = Host()
        host.launch()
        host.command.receive(.reply(.init(id: 1, result: result)))
        try await host.waitForRow("draft")
        host.event(.search(text: "Good morning"))
        try await host.waitForRow("draft")
        #expect(host.calls == [.selectedText])
        guard case .list(let list) = host.renders.last?.ui else {
            Issue.record("未显示输入框")
            continue
        }
        let primary = try #require(list.sections.first?.items.first?.actions.first)
        #expect(primary.id == "translate")
        host.event(.action(primary.id))
        try await host.waitForRow("main")
        host.event(.action("source"))
        #expect(host.speech.last?.text == "Good morning")
    }
}

@Test("迟到的选区不覆盖输入，回车提交前使用最新草稿")
@MainActor func selection() async throws {
    let host = Host()
    host.launch()
    #expect(host.calls == [.selectedText])
    host.event(.search(text: "first"))
    host.event(.search(text: "second"))
    host.command.receive(.reply(.init(id: 1, result: .success(.text("late")))))
    #expect(host.renders.count == 3)
    host.event(.action("translate"), revision: 1)
    try await host.waitForRow("main")
    host.event(.action("source"))
    #expect(host.speech.last?.text == "second")
    host.event(.search(text: "third"))
    #expect(!host.speech.speaking)
    host.event(.action("clear"))
    guard case .list(let list) = host.renders.last?.ui else {
        Issue.record("未回到输入页")
        return
    }
    #expect(list.controls?.searchText == "" && list.showsPreview == false)
}

@Test("自动翻译选区，提交失败可重试，旧重试不会覆盖新草稿")
@MainActor func retry() async throws {
    let host = Host()
    host.launch { _, _, _ in throw TranslationError("模拟超时") }
    host.command.receive(.reply(.init(id: 1, result: .success(.text("selected")))))
    try await host.waitForRow("error")
    let rev = try #require(host.renders.last?.revision)
    host.event(.action("retry"))
    host.event(.action("retry"), revision: rev)
    try await host.waitForRow("error")
    #expect(host.renders.count == rev + 2)
    host.event(.search(text: "new"))
    host.event(.action("retry"), revision: rev)
    try await host.waitForRow("draft")
}

@Test("编辑器保存语言和换行，不自动翻译，拒绝过期页面事件")
@MainActor func form() async throws {
    let host = Host()
    defer { try? FileManager.default.removeItem(at: host.folder) }
    host.launch()
    host.event(.action("edit"))
    #expect(host.calls.last == .navigate(screen: "edit", replacing: false, origin: nil))
    let token = UUID()
    host.command.receive(.screen(.init(id: "edit", token: token)))
    host.event(.formChange(fieldID: "mode", value: .text("zh-en")))
    guard case .form(let form) = host.renders.last?.ui else {
        Issue.record("未显示编辑器")
        return
    }
    #expect(form.fields.count == 2)
    host.event(.formChange(fieldID: "mode", value: .text("custom")))
    host.event(
        .submit(
            action: "save",
            values: [
                "text": .text("一\n二"), "mode": .text("custom"), "from": .text("zh-CHS"), "to": .text("fr"),
            ]))
    #expect(host.calls.last == .popScreen(origin: token))
    host.command.receive(.screen(.init(id: nil, token: UUID())))
    host.command.receive(.event(.init(revision: 1, input: .search(text: "过期"), screenToken: token)))
    host.command.receive(.reply(.init(id: 1, result: .success(.text("迟到")))))
    let file = host.folder.appending(path: "languages.json")
    #expect(LanguageSettings.read(file) == LanguageSettings(from: "zh-CHS", to: "fr"))
    try await host.waitForRow("draft")
    guard case .list(let list) = host.renders.last?.ui else {
        Issue.record("未显示草稿")
        return
    }
    #expect(list.controls?.searchText == "一 二")
    host.event(.loadPreview(.init(id: UUID(), itemID: "draft", query: "一 二", filterID: nil)))
    guard case .preview(let preview) = host.messages.last else {
        Issue.record("未返回预览")
        return
    }
    #expect(preview.detail?.markdown == "一  \n二")
    try Data(#"{"from":"bad","to":"fr","bilingual":false}"#.utf8).write(to: file)
    #expect(LanguageSettings.read(file) == LanguageSettings())
}

private actor Pending {
    var resume: CheckedContinuation<Void, Never>?
    func hold() async { await withCheckedContinuation { resume = $0 } }
    func release() {
        resume?.resume()
        resume = nil
    }
}

@Test("切换输入和退出均取消在途请求，迟到的结果不再渲染")
@MainActor func cancellation() async throws {
    for stop in [false, true] {
        let host = Host()
        let pending = Pending()
        let (stream, signal) = AsyncStream<Bool>.makeStream()
        host.launch("old") { _, _, _ in
            await pending.hold()
            signal.yield(Task.isCancelled)
            signal.finish()
            throw TranslationError("旧请求迟到")
        }
        let deadline = ContinuousClock.now + .seconds(3)
        while await pending.resume == nil && ContinuousClock.now < deadline {
            try await Task.sleep(for: .milliseconds(1))
        }
        try #require(await pending.resume != nil)
        if stop { host.command.stop() } else { host.event(.search(text: "new")) }
        let count = host.renders.count
        await pending.release()
        for await cancelled in stream { #expect(cancelled) }
        await Task.yield()
        #expect(count == host.renders.count)
    }
}
