import Foundation

enum Languages {
    static let codes = [
        "auto", "zh-CHS", "en", "ja", "ko", "fr", "es", "pt", "it",
        "ru", "vi", "de", "ar", "id", "af", "bs", "bg", "yue",
        "ca", "hr", "cs", "da", "nl", "et", "fj", "fi", "el",
        "ht", "he", "hi", "hu", "sw", "lv", "lt", "ms", "mt",
        "no", "fa", "pl", "ro", "sk", "sl", "sv", "ty", "th",
        "to", "tr", "uk", "ur", "cy", "sq", "am", "hy", "az",
        "bn", "eu", "be", "co", "eo", "tl", "fy", "gl", "ka",
        "gu", "ha", "is", "ig", "ga", "jw", "kn", "kk", "km",
        "ku", "ky", "lo", "la", "lb", "mk", "mg", "ml", "mi",
        "mr", "mn", "my", "ne", "ny", "ps", "pa", "sm", "gd",
        "st", "sn", "sd", "si", "so", "su", "tg", "ta", "te",
        "uz", "xh", "yi", "yo", "zu", "haw", "ceb", "yua", "sr-Cyrl",
        "sr-Latn", "otq", "tlh", "mww",
    ]
    private static let locale = Locale(identifier: "zh-Hans")
    private static let titles = [
        "auto": "自动识别", "zh-CHS": "简体中文", "zh-CHT": "繁体中文", "jw": "爪哇语",
        "sr-Cyrl": "塞尔维亚语（西里尔字母）", "sr-Latn": "塞尔维亚语（拉丁字母）",
        "otq": "克雷塔罗奥托米语", "mww": "白苗语", "yua": "尤卡坦玛雅语",
    ]

    static func title(_ code: String) -> String {
        titles[code] ?? locale.localizedString(forLanguageCode: code) ?? code
    }
}
