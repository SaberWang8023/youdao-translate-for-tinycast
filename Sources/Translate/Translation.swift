import CryptoKit
import Foundation
import TinycastProtocol

struct LanguageSettings: Codable, Equatable {
    var from = "auto"
    var to = "auto"
    var bilingual = false

    var title: String {
        bilingual ? "中英快捷互译" : "\(Languages.title(from)) → \(Languages.title(to))"
    }

    static func read(_ file: URL) -> Self {
        guard let data = try? Data(contentsOf: file),
            let stored = try? JSONDecoder().decode(Self.self, from: data),
            Languages.codes.contains(stored.from), Languages.codes.contains(stored.to)
        else { return Self() }
        return stored
    }

    func direction(_ text: String) -> (from: String, to: String) {
        guard bilingual else { return (from, to) }
        let intoChinese = ("auto", "zh-CHS")
        if text.contains(/[\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/) { return intoChinese }
        let han = text.matches(of: /\p{sc=Han}/).count
        guard han > 0 else { return intoChinese }
        let words = text.replacing(/\p{sc=Han}+/, with: " ").matches(of: /\p{L}+/).count
        return han >= words ? ("zh-CHS", "en") : intoChinese
    }
}

struct Preferences {
    let key: String
    let secret: String
    let clean: Bool
    let split: Bool

    init(_ values: [String: ExtensionWire.Value]) {
        func text(_ name: String) -> String {
            guard case .text(let s) = values[name] else { return "" }
            return s.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        key = text("app-key")
        secret = text("app-secret")
        clean = values["handle-annotation"] == .bool(true)
        split = values["split-camel-case"] != .bool(false)
    }
}

struct TranslationError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

struct Query {
    let source: String
    let text: String
    let from: String
    let to: String

    init(_ draft: String, settings: LanguageSettings, preferences: Preferences) throws {
        let normalized = draft.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(
            of: "\r", with: "\n")
        source = (preferences.clean ? Self.clean(normalized) : normalized).trimmingCharacters(
            in: .whitespacesAndNewlines)
        guard !source.isEmpty else { throw TranslationError("请输入要翻译的文字。") }
        text = preferences.split ? Self.split(source) : source
        (from, to) = settings.direction(source)
    }

    private static func split(_ text: String) -> String {
        guard text.wholeMatch(of: /[a-zA-Z][a-zA-Z0-9]*/) != nil else { return text }
        let words =
            text
            .replacingOccurrences(of: "([A-Z]{2})([A-Z][a-z])", with: "$1 $2", options: .regularExpression)
            .replacingOccurrences(of: "([a-z0-9])([A-Z])", with: "$1 $2", options: .regularExpression)
            .split(separator: " ")
        guard words.count > 1 else { return text }
        return words.map { $0.contains(where: \.isLowercase) ? $0.lowercased() : String($0) }.joined(
            separator: " ")
    }

    private static func clean(_ text: String) -> String {
        let lines = text.components(separatedBy: "\n")
        var result: [String] = []
        var index = 0
        while index < lines.count {
            let line = lines[index]
            let first = index
            index += 1
            let trimmed = line.drop(while: \.isWhitespace)
            if trimmed.hasPrefix("//") {
                var rest = trimmed.dropFirst(2)
                if rest.first == "/" || rest.first == "!" { rest = rest.dropFirst() }
                if rest.first == " " || rest.first == "\t" { rest = rest.dropFirst() }
                result.append(String(rest))
                continue
            }
            guard trimmed.hasPrefix("/*") else {
                result.append(line)
                continue
            }
            var tail = trimmed.dropFirst(2)
            while !tail.contains("*/") && index < lines.count {
                tail = lines[index][...]
                index += 1
            }
            // 未闭合或末尾仍有代码时，保留整个区块。
            guard let end = tail.range(of: "*/"), tail[end.upperBound...].allSatisfy(\.isWhitespace) else {
                result.append(contentsOf: lines[first..<index])
                continue
            }
            var body = lines[first..<index].joined(separator: "\n")
                .trimmingCharacters(in: .whitespacesAndNewlines).dropFirst(2).dropLast(2)
            if body.first == "*" { body = body.dropFirst() }
            result.append(
                String(body).replacing(/\n[ \t]*\*(?:[ \t]|(?=\n|$))/, with: "\n")
                    .trimmingCharacters(in: .whitespacesAndNewlines))
        }
        return result.joined(separator: "\n")
    }

    // 与有道服务端保持一致，按 UTF-16 计数，截断后落单的代理项编码成问号。
    static func signingInput(_ text: String) -> String {
        let units = text.utf16
        guard units.count > 20 else { return text }
        var first = Array(units.prefix(10))
        var last = Array(units.suffix(10))
        if UTF16.isLeadSurrogate(first[9]) { first[9] = 0x3F }
        if UTF16.isTrailSurrogate(last[0]) { last[0] = 0x3F }
        return String(decoding: first, as: UTF16.self) + String(units.count)
            + String(decoding: last, as: UTF16.self)
    }

    func request(_ prefs: Preferences, salt: String = UUID().uuidString, now: Date = .now) throws -> URLRequest
    {
        guard !prefs.key.isEmpty, !prefs.secret.isEmpty else { throw TranslationError("请在扩展设置中填写应用 ID 和应用密钥。") }
        let time = String(Int(now.timeIntervalSince1970))
        let input = Self.signingInput(text)
        let digest = SHA256.hash(data: Data((prefs.key + input + salt + time + prefs.secret).utf8))
        let fields = [
            "appKey": prefs.key, "q": text, "from": from, "to": to, "salt": salt, "curtime": time,
            "signType": "v3", "sign": digest.map { String(format: "%02x", $0) }.joined(),
        ]
        var components = URLComponents()
        components.queryItems = fields.sorted { $0.key < $1.key }.map {
            URLQueryItem(name: $0.key, value: $0.value)
        }
        var request = URLRequest(url: URL(string: "https://openapi.youdao.com/api")!, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
        request.httpBody = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B").data(
            using: .utf8)
        return request
    }
}

struct Translation {
    struct WebEntry {
        let key: String
        let lines: [String]
    }
    let source: String
    let from: String
    let to: String
    let lines: [String]
    let phonetic: String?
    let explanations: [String]
    let web: [WebEntry]
    let url: URL?

    init(_ data: Data, query: Query) throws {
        func strings(_ raw: Any?) -> [String] {
            (raw as? [Any] ?? []).compactMap { $0 as? String }.filter { !$0.allSatisfy(\.isWhitespace) }
        }
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let code = json["errorCode"].map({ String(describing: $0) }), code.wholeMatch(of: /[0-9]+/) != nil
        else { throw TranslationError("有道翻译返回了无效响应。") }
        if code != "0" {
            let message = Self.errors[code] ?? "有道翻译失败"
            throw TranslationError("\(message)（错误码 \(code)）。")
        }
        lines = strings(json["translation"])
        guard !lines.isEmpty else { throw TranslationError("有道翻译没有返回译文。") }
        let pair = (json["l"] as? String ?? "").components(separatedBy: "2")
        source = query.source
        from = pair[0].isEmpty ? query.from : pair[0]
        to = pair.count == 2 && !pair[1].isEmpty ? pair[1] : query.to
        let basic = json["basic"] as? [String: Any]
        phonetic = basic?["phonetic"] as? String
        explanations = strings(basic?["explains"])
        web = (json["web"] as? [Any] ?? []).compactMap { raw in
            guard let row = raw as? [String: Any], let key = row["key"] as? String else { return nil }
            let values = strings(row["value"])
            return values.isEmpty ? nil : WebEntry(key: key, lines: values)
        }
        if let raw = (json["webdict"] as? [String: Any])?["url"] as? String,
            var parts = URLComponents(string: raw), ["http", "https"].contains(parts.scheme?.lowercased()),
            let host = parts.host, host == "youdao.com" || host.hasSuffix(".youdao.com")
        {
            parts.scheme = "https"
            url = parts.url
        } else {
            url = nil
        }
    }

    private static let errors = [
        "101": "翻译请求缺少必要参数",
        "102": "有道不支持当前语言组合，请更换语言",
        "103": "原文太长，请缩短文字或分段翻译",
        "108": "应用 ID 无效，请检查扩展设置",
        "110": "应用没有可用的翻译服务，请在有道智云控制台检查服务绑定",
        "111": "开发者账号无效，请检查有道智云账号",
        "112": "当前翻译服务不可用，请检查有道智云控制台",
        "113": "请先输入要翻译的文字",
        "202": "请求校验失败，请检查扩展设置中的应用 ID 和应用密钥",
        "401": "有道智云账号已欠费，请充值后重试",
        "411": "翻译请求过于频繁，请稍后重试",
        "412": "长文本请求过于频繁，请稍后重试",
        "206": "请检查本机时间设置",
        "207": "请求已过期，请重试",
    ]

    static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpCookieStorage = nil
        config.urlCredentialStorage = nil
        config.timeoutIntervalForResource = 15
        return URLSession(configuration: config)
    }()

    @concurrent static func fetch(_ draft: String, _ settings: LanguageSettings, _ prefs: Preferences)
        async throws -> Self
    {
        let query = try Query(draft, settings: settings, preferences: prefs)
        let request = try query.request(prefs)
        try Task.checkCancellation()
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                throw URLError(.badServerResponse)
            }
            return try Self(data, query: query)
        } catch let error as TranslationError { throw error } catch URLError.timedOut {
            throw TranslationError("请求超时，请重试。")
        } catch { throw TranslationError("无法读取有道翻译响应，请检查网络后重试。") }
    }
}
