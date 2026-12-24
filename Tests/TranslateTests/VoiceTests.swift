import AVFAudio
import Testing

@testable import Translate

@Test("按当前 Mac 的语音库匹配中英文，缺少语言时返回可读提示")
@MainActor func voices() throws {
    let installed = AVSpeechSynthesisVoice.speechVoices()
    for (code, locale, preferred) in [("en", "en-US", "Samantha"), ("zh-CHS", "zh-CN", "Tingting")] {
        guard installed.contains(where: { $0.language == locale }) else { continue }
        let voice = try #require(try Speech.voice(for: code, among: installed))
        #expect(voice.language == locale)
        if installed.contains(where: { $0.name == preferred && $0.language == locale }) {
            #expect(voice.name == preferred || voice.name.hasPrefix(preferred + " ("))
        }
        print("朗读匹配：\(code) → \(voice.language)（\(voice.name)）")
    }
    #expect(try Speech.voice(for: "auto", among: []) == nil)
    #expect(throws: TranslationError.self) { try Speech.voice(for: "zh-CHT", among: []) }
    let onlyEnglish = installed.filter { $0.language.hasPrefix("en-") }
    #expect(throws: TranslationError.self) { try Speech.voice(for: "zh-CHS", among: onlyEnglish) }
}
