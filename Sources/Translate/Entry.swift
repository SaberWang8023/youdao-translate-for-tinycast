import Foundation
import TinycastProtocol

@main
struct Entry {
    @MainActor static func main() async throws {
        if CommandLine.arguments.dropFirst().first == "--pack" {
            var manifest = try ExtensionManifest.validated(
                from: Data(contentsOf: URL(filePath: "extension.json")))
            manifest.api = .current
            try FileHandle.standardOutput.write(contentsOf: JSONEncoder().encode(manifest))
            return
        }

        // 管道读取会阻塞，单独读入并保持事件顺序，让网络请求和朗读可以随时被取消。
        let stream = AsyncStream<ExtensionWire.ToExtension> { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                defer { continuation.finish() }
                while let message = try? PipeFraming.read(
                    ExtensionWire.ToExtension.self, from: .standardInput,
                    maximum: ExtensionWire.maximumFrameBytes)
                {
                    continuation.yield(message)
                    if case .stop = message { return }
                }
            }
        }
        var command: Command?
        defer { command?.stop() }
        for await message in stream {
            switch message {
            case .start(let start):
                guard command == nil, start.command == "translate" else { return }
                command = Command(start) { message in
                    do {
                        try PipeFraming.write(
                            message, to: .standardOutput, maximum: ExtensionWire.maximumFrameBytes)
                    } catch { exit(1) }
                }
            case .stop: return
            default: command?.receive(message)
            }
        }
    }
}
