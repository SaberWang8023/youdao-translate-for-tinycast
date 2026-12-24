import Foundation
import TinycastProtocol

@MainActor
final class Command {
    typealias Fetch = @Sendable (String, LanguageSettings, Preferences) async throws -> Translation
    private let send: (ExtensionWire.ToMainApp) -> Void
    private let fetch: Fetch
    private let preferences: Preferences
    private let file: URL
    private var settings: LanguageSettings
    private var draft = ""
    private var phase = Phase.draft
    private var view: CommandView?
    private var revision = 0
    private var token: UUID?
    private var editor: LanguageSettings?
    private var saved = false
    private var waitingForSelection = false
    private var nextID = 0
    private var replies: [Int: (ExtensionWire.Reply) -> Void] = [:]
    private var task: Task<Void, Never>?
    private let speech: any SpeechPlayback

    init(
        _ start: ExtensionWire.Start, fetch: @escaping Fetch = Translation.fetch,
        speech: any SpeechPlayback = Speech(),
        send: @escaping (ExtensionWire.ToMainApp) -> Void
    ) {
        self.send = send
        self.fetch = fetch
        self.speech = speech
        preferences = Preferences(start.preferences)
        file = start.dataFolder.appending(path: "languages.json")
        settings = LanguageSettings.read(file)
        speech.didFinish = { [weak self] in self?.render() }
        if let text = start.arguments?["text"], !text.allSatisfy(\.isWhitespace) {
            draft = text
            translate(rewrite: true)
        } else {
            waitingForSelection = true
            render()
            call(.selectedText) { [weak self] reply in
                guard let self, waitingForSelection else { return }
                waitingForSelection = false
                guard case .success(.text(let text)) = reply.result, !text.allSatisfy(\.isWhitespace) else {
                    return
                }
                draft = text
                translate(rewrite: true)
            }
        }
    }

    func receive(_ message: ExtensionWire.ToExtension) {
        switch message {
        case .start: break
        case .stop: stop()
        case .reply(let reply): replies.removeValue(forKey: reply.id)?(reply)
        case .screen(let screen):
            token = screen.token
            if screen.id == "edit" {
                editor = settings
                render()
            } else {
                editor = nil
                // 返回表单时宿主先还原旧搜索栏，待还原完成再写回新原文。
                if saved {
                    publish(.list(.init(sections: [])))
                    saved = false
                }
                render(rewrite: true)
            }
        case .event(let event):
            guard event.screenToken == token else { return }
            switch event.input {
            case .loadPreview(let request?):
                let detail = view?.preview.map { ExtensionUI.Detail(markdown: CommandView.markdown($0)) }
                send(.preview(.init(request: request, screenToken: token, detail: detail)))
            case .search(let text, _) where editor == nil:
                guard text != query else { return }
                reset(text)
                render()
            case .action(let action) where editor == nil:
                // 宿主会在回车前补发搜索事件，此时动作仍携带上一帧的版本号。
                guard event.revision == revision || action == "edit" || action == "translate" else { return }
                perform(action)
            case .formChange(let name, .text(let value)) where editor != nil:
                let old = editor?.bilingual
                updateField(name, value)
                if old != editor?.bilingual { render() }
            case .submit("save", let values) where editor != nil:
                guard let id = event.actionToken else { return }
                save(values, id: id)
            default: break
            }
        }
    }

    func stop() {
        task?.cancel()
        task = nil
        speech.stop()
        replies.removeAll()
    }

    private var query: String { draft.split(whereSeparator: \.isNewline).joined(separator: " ") }

    private func reset(_ text: String) {
        waitingForSelection = false
        task?.cancel()
        task = nil
        speech.stop()
        draft = text
        phase = .draft
    }

    private func call(_ call: ExtensionWire.HostCall, reply: ((ExtensionWire.Reply) -> Void)? = nil) {
        nextID += 1
        replies[nextID] = reply
        send(.request(.init(id: nextID, call: call)))
    }

    private func notify(_ message: String, failed: Bool = true) {
        call(
            .showToast(
                id: UUID(), content: .init(message: message, style: failed ? .failure : .success), origin: token
            ))
    }

    private func publish(_ ui: ExtensionUI) {
        revision += 1
        send(.render(.init(revision: revision, ui: ui, screenToken: token)))
    }

    private func render(rewrite: Bool = false) {
        if let editor {
            publish(CommandView.editor(draft, editor))
            return
        }
        let current = CommandView(
            draft: draft, settings: settings, phase: phase,
            speaking: speech.speaking, search: rewrite ? query : nil)
        view = current
        publish(current.ui)
    }

    private func translate(rewrite: Bool = false) {
        guard task == nil else { return }
        guard !draft.allSatisfy(\.isWhitespace) else {
            notify("请输入或选中文字")
            return
        }
        phase = .loading
        task = Task { [weak self, fetch, draft, settings, preferences] in
            let result: Phase
            do { result = .ready(try await fetch(draft, settings, preferences)) } catch {
                result = .failed(error.localizedDescription)
            }
            guard let self, !Task.isCancelled else { return }
            self.task = nil
            phase = result
            if editor == nil { render() }
        }
        render(rewrite: rewrite)
    }

    private func perform(_ action: String) {
        waitingForSelection = false
        switch action {
        case "edit":
            speech.stop()
            call(.navigate(screen: "edit", replacing: false, origin: token))
        case "clear":
            reset("")
            render(rewrite: true)
        case "translate":
            if case .draft = phase { translate() }
        case "retry":
            if case .failed = phase { translate() }
        case "settings": call(.openSettings)
        case "stop":
            speech.stop()
            render()
        default:
            guard case .ready(let result) = phase else { return }
            if action == "open", let url = result.url {
                call(.open(url))
                return
            }
            if action.hasPrefix("copy-"), let text = view?.copies[String(action.dropFirst(5))] {
                call(.copy(text: text)) { [weak self] reply in
                    switch reply.result {
                    case .success: self?.notify("已复制", failed: false)
                    case .failure: self?.notify("复制失败，请重试。")
                    }
                }
                return
            }
            do {
                if action == "source" {
                    try speech.speak(result.source, language: result.from)
                } else if action.hasPrefix("read-"), let text = view?.copies[String(action.dropFirst(5))] {
                    try speech.speak(text, language: result.to)
                } else {
                    return
                }
            } catch { notify(error.localizedDescription) }
            render()
        }
    }

    private func updateField(_ name: String, _ value: String) {
        switch name {
        case "mode": editor?.bilingual = value == "zh-en"
        case "from" where Languages.codes.contains(value): editor?.from = value
        case "to" where Languages.codes.contains(value): editor?.to = value
        default: break
        }
    }

    private func save(_ values: [String: ExtensionUI.Form.Value], id: UUID) {
        for (name, value) in values {
            if case .text(let text) = value { updateField(name, text) }
        }
        guard let editor, case .text(let text) = values["text"] else { return }
        do {
            try FileManager.default.createDirectory(
                at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONEncoder().encode(editor).write(to: file, options: .atomic)
        } catch {
            let rejection = ExtensionUI.Form.Rejection(message: "无法保存语言设置。请检查数据目录的写入权限。")
            send(.formSubmission(.init(id: id, screenToken: token, rejection: rejection)))
            return
        }
        reset(text)
        settings = editor
        saved = true
        send(.formSubmission(.init(id: id, screenToken: token)))
        call(.popScreen(origin: token))
    }
}
