import AppKit
import Foundation

final class HarnessShareApp: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private var window: NSWindow!
    private let statusLabel = NSTextField(wrappingLabelWithString: "")

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.activate(ignoringOtherApps: true)
        buildWindow()
        testConnection()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func buildWindow() {
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 520, height: 390),
            styleMask: [.titled, .closable, .miniaturizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Harness Share"
        window.center()
        window.delegate = self
        window.isReleasedWhenClosed = false

        let content = NSStackView()
        content.orientation = .vertical
        content.alignment = .centerX
        content.spacing = 18
        content.edgeInsets = NSEdgeInsets(top: 34, left: 34, bottom: 30, right: 34)
        content.translatesAutoresizingMaskIntoConstraints = false
        window.contentView?.addSubview(content)
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor),
            content.topAnchor.constraint(equalTo: window.contentView!.topAnchor),
            content.bottomAnchor.constraint(equalTo: window.contentView!.bottomAnchor),
        ])

        let icon = NSImageView()
        if let iconURL = Bundle.main.url(forResource: "HarnessShare", withExtension: "icns") {
            icon.image = NSImage(contentsOf: iconURL)
        } else {
            icon.image = NSImage(systemSymbolName: "square.and.arrow.up.fill", accessibilityDescription: "Share")
            icon.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 52, weight: .medium)
            icon.contentTintColor = .systemBlue
        }
        icon.imageScaling = .scaleProportionallyUpOrDown
        icon.translatesAutoresizingMaskIntoConstraints = false
        icon.widthAnchor.constraint(equalToConstant: 72).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 72).isActive = true
        content.addArrangedSubview(icon)

        let title = NSTextField(labelWithString: "共享到 DeepSeek Harness")
        title.font = .systemFont(ofSize: 24, weight: .bold)
        content.addArrangedSubview(title)

        let instructions = NSTextField(wrappingLabelWithString: "在微信、Finder、Safari 等 App 中选择内容，打开“共享…”菜单，然后选择 Harness。文本、链接和文件会进入新的 Harness 会话。")
        instructions.font = .systemFont(ofSize: 14)
        instructions.textColor = .secondaryLabelColor
        instructions.alignment = .center
        instructions.maximumNumberOfLines = 4
        content.addArrangedSubview(instructions)
        instructions.widthAnchor.constraint(equalToConstant: 440).isActive = true

        statusLabel.font = .systemFont(ofSize: 13)
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.alignment = .center
        statusLabel.maximumNumberOfLines = 3
        content.addArrangedSubview(statusLabel)

        let buttons = NSStackView()
        buttons.orientation = .horizontal
        buttons.spacing = 12
        let testButton = NSButton(title: "测试连接", target: self, action: #selector(testConnection))
        testButton.bezelStyle = .rounded
        let openButton = NSButton(title: "打开 Harness", target: self, action: #selector(openHarness))
        openButton.bezelStyle = .rounded
        openButton.keyEquivalent = "\r"
        buttons.addArrangedSubview(testButton)
        buttons.addArrangedSubview(openButton)
        content.addArrangedSubview(buttons)

        let hint = NSTextField(wrappingLabelWithString: "若分享菜单尚未显示 Harness，请打开“系统设置 → 通用 → 登录项与扩展 → 共享”，启用 Harness Share。")
        hint.font = .systemFont(ofSize: 12)
        hint.textColor = .tertiaryLabelColor
        hint.alignment = .center
        hint.maximumNumberOfLines = 3
        content.addArrangedSubview(hint)
        hint.widthAnchor.constraint(equalToConstant: 440).isActive = true
    }

    @objc private func testConnection() {
        statusLabel.stringValue = "正在检查本机插件连接…"
        ShareBridge.health { result in
            DispatchQueue.main.async {
                switch result {
                case .success(let message): self.statusLabel.stringValue = "✓ \(message)"
                case .failure(let error): self.statusLabel.stringValue = error.localizedDescription
                }
            }
        }
    }

    @objc private func openHarness() {
        ShareBridge.openHarness()
    }
}

let application = NSApplication.shared
let applicationDelegate = HarnessShareApp()
application.delegate = applicationDelegate
application.setActivationPolicy(.regular)
application.run()
