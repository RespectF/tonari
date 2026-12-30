// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "DeskPet",
    platforms: [.macOS(.v15)],
    targets: [
        .target(name: "PetCore"),
        .executableTarget(name: "DeskPet", dependencies: ["PetCore"]),
        .testTarget(name: "PetCoreTests", dependencies: ["PetCore"]),
    ]
)
