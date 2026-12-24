import AVFAudio
import Foundation

@MainActor
protocol SpeechPlayback: AnyObject {
    var didFinish: (() -> Void)? { get set }
    var speaking: Bool { get }
    func speak(_ text: String, language: String) throws
    func stop()
}

@MainActor
final class Speech: NSObject, SpeechPlayback, AVSpeechSynthesizerDelegate {
    private lazy var synthesizer: AVSpeechSynthesizer = {
        let engine = AVSpeechSynthesizer()
        engine.delegate = self
        return engine
    }()
    private var active: AVSpeechUtterance?
    var didFinish: (() -> Void)?
    var speaking: Bool { active != nil }

    static func locales(_ code: String) -> [String] {
        switch code.lowercased() {
        case "zh-chs": ["zh-CN"]
        case "zh-cht": ["zh-TW", "zh-HK"]
        case "yue": ["yue-HK", "zh-HK"]
        case "en": ["en-US", "en-GB"]
        case "fr": ["fr-FR", "fr-CA"]
        case "es": ["es-ES", "es-MX"]
        case "pt": ["pt-BR", "pt-PT"]
        case "jw": ["jv"]
        default: [code]
        }
    }

    func speak(_ text: String, language: String) throws {
        stop()
        let utterance = AVSpeechUtterance(string: text)
        if !language.isEmpty, language != "auto" {
            let voices = AVSpeechSynthesisVoice.speechVoices()
            let names = [
                "zh-CN": "Tingting", "zh-HK": "Sinji", "zh-TW": "Meijia", "en-US": "Samantha",
                "en-GB": "Daniel",
            ]
            let locales = Self.locales(language)
            let exact = locales.lazy.compactMap { locale in
                let matches = voices.filter { $0.language == locale }
                return matches.first { $0.name == names[locale] } ?? matches.first
            }.first
            let prefix = (language == "jw" ? "jv" : language) + "-"
            guard let voice = exact ?? voices.first(where: { $0.language.hasPrefix(prefix) }) else {
                throw TranslationError("macOS 尚未安装「\(Languages.title(language))」语音。")
            }
            utterance.voice = voice
        }
        active = utterance
        synthesizer.speak(utterance)
    }

    func stop() {
        guard active != nil else { return }
        active = nil
        synthesizer.stopSpeaking(at: .immediate)
    }

    nonisolated func speechSynthesizer(
        _ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance
    ) {
        let id = ObjectIdentifier(utterance)
        Task { @MainActor in
            guard let current = active, ObjectIdentifier(current) == id else { return }
            active = nil
            didFinish?()
        }
    }
}
