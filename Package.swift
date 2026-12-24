// swift-tools-version: 6.4
import PackageDescription

let package = Package(
    name: "YoudaoTranslate",
    platforms: [.macOS(.v26)],
    targets: [
        .target(name: "TinycastProtocol", path: "Vendor/TinycastProtocol"),
        .executableTarget(name: "Translate", dependencies: ["TinycastProtocol"]),
        .testTarget(name: "TranslateTests", dependencies: ["Translate", "TinycastProtocol"]),
    ]
)
