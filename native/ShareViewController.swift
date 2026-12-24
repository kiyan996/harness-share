import AppKit
import Foundation
import UniformTypeIdentifiers

@objc(ShareViewController)
final class ShareViewController: NSViewController {
    private let summaryLabel = NSTextField(wrappingLabelWithString: "正在读取分享内容…")
    private let statusLabel = NSTextField(wrappingLabelWithString: "")
    private let spinner = NSProgressIndicator()
    private let shareButton = NSButton(title: "添加到 Harness 对话", target: nil, action: nil)
    private let projectPopup = NSPopUpButton()
    private let sessionPopup = NSPopUpButton()
    private var targetCatalog: ShareTargetCatalog?
    private var busy = false

    override func loadView() {
        view = NSView(frame: NSRect(x: 0, y: 0, width: 480, height: 390))
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        NSLog("HarnessShare viewDidLoad")
        buildInterface()
        summarizeInput()
    }

    private func buildInterface() {
        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 16
        stack.edgeInsets = NSEdgeInsets(top: 24, left: 24, bottom: 22, right: 24)
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            stack.topAnchor.constraint(equalTo: view.topAnchor),
            stack.bottomAnchor.constraint(lessThanOrEqualTo: view.bottomAnchor),
        ])

        let icon = NSImageView()
        if let iconURL = Bundle.main.url(forResource: "HarnessShare", withExtension: "icns") {
            icon.image = NSImage(contentsOf: iconURL)
        } else {
            icon.image = NSImage(systemSymbolName: "square.and.arrow.up.fill", accessibilityDescription: "Share")
            icon.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 34, weight: .medium)
            icon.contentTintColor = .systemBlue
        }
        icon.imageScaling = .scaleProportionallyUpOrDown
        icon.translatesAutoresizingMaskIntoConstraints = false
        icon.widthAnchor.constraint(equalToConstant: 56).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 56).isActive = true
        stack.addArrangedSubview(icon)

        let title = NSTextField(labelWithString: "共享到 DeepSeek Harness")
        title.font = .systemFont(ofSize: 20, weight: .semibold)
        stack.addArrangedSubview(title)

        summaryLabel.maximumNumberOfLines = 4
        summaryLabel.alignment = .center
        summaryLabel.textColor = .secondaryLabelColor
        stack.addArrangedSubview(summaryLabel)
        summaryLabel.widthAnchor.constraint(equalToConstant: 420).isActive = true

        func makeTargetRow(_ title: String, popup: NSPopUpButton) -> NSStackView {
            let row = NSStackView()
            row.orientation = .horizontal
            row.alignment = .centerY
            row.spacing = 12
            let label = NSTextField(labelWithString: title)
            label.textColor = .secondaryLabelColor
            label.widthAnchor.constraint(equalToConstant: 48).isActive = true
            popup.widthAnchor.constraint(equalToConstant: 350).isActive = true
            row.addArrangedSubview(label)
            row.addArrangedSubview(popup)
            return row
        }
        projectPopup.addItem(withTitle: "正在读取项目…")
        projectPopup.target = self
        projectPopup.action = #selector(projectChanged)
        sessionPopup.addItem(withTitle: "＋ 新建会话")
        sessionPopup.menu?.items.first?.representedObject = ""
        stack.addArrangedSubview(makeTargetRow("项目", popup: projectPopup))
        stack.addArrangedSubview(makeTargetRow("会话", popup: sessionPopup))

        statusLabel.maximumNumberOfLines = 3
        statusLabel.alignment = .center
        statusLabel.font = .systemFont(ofSize: 12)
        statusLabel.textColor = .secondaryLabelColor
        stack.addArrangedSubview(statusLabel)
        statusLabel.widthAnchor.constraint(equalToConstant: 390).isActive = true

        spinner.style = .spinning
        spinner.controlSize = .small
        spinner.isHidden = true
        stack.addArrangedSubview(spinner)

        let buttons = NSStackView()
        buttons.orientation = .horizontal
        buttons.spacing = 12
        let cancel = NSButton(title: "取消", target: self, action: #selector(cancel))
        cancel.bezelStyle = .rounded
        shareButton.target = self
        shareButton.action = #selector(startShare)
        shareButton.bezelStyle = .rounded
        // Opening the share sheet must never submit through a default Return
        // action. Mouse, Space and accessibility activation remain explicit.
        shareButton.keyEquivalent = ""
        buttons.addArrangedSubview(cancel)
        buttons.addArrangedSubview(shareButton)
        stack.addArrangedSubview(buttons)
    }

    private var providers: [NSItemProvider] {
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        return items.flatMap { $0.attachments ?? [] }
    }

    private func summarizeInput() {
        let count = providers.count
        summaryLabel.stringValue = count == 0 ? "未读取到内容" : "已读取 \(count) 项内容。附件保留在输入框中，由你补充要求并手动发送；文件夹会压缩为 ZIP。"
        shareButton.isEnabled = count > 0
        ShareBridge.targets { result in
            DispatchQueue.main.async {
                switch result {
                case .success(let catalog):
                    self.targetCatalog = catalog
                    self.populateProjects(catalog.workspaces)
                case .failure(let error):
                    self.projectPopup.removeAllItems()
                    self.projectPopup.addItem(withTitle: "Desktop（默认新会话）")
                    self.statusLabel.stringValue = "项目列表读取失败，将使用 Desktop 新会话：\(error.localizedDescription)"
                }
            }
        }
    }

    private func populateProjects(_ workspaces: [ShareTargetWorkspace]) {
        projectPopup.removeAllItems()
        if workspaces.isEmpty {
            projectPopup.addItem(withTitle: "Desktop（新会话）")
            projectPopup.menu?.items.first?.representedObject = ""
        } else {
            for workspace in workspaces {
                projectPopup.addItem(withTitle: workspace.title)
                projectPopup.menu?.items.last?.representedObject = workspace.id
            }
            if let desktop = workspaces.firstIndex(where: { $0.title == "Desktop" || $0.path.hasSuffix("/Desktop") }) {
                projectPopup.selectItem(at: desktop)
            }
        }
        reloadSessions()
    }

    @objc private func projectChanged() {
        reloadSessions()
    }

    private func reloadSessions() {
        sessionPopup.removeAllItems()
        sessionPopup.addItem(withTitle: "＋ 新建会话")
        sessionPopup.menu?.items.first?.representedObject = ""
        guard let workspaceId = projectPopup.selectedItem?.representedObject as? String,
              let workspace = targetCatalog?.workspaces.first(where: { $0.id == workspaceId }) else { return }
        for session in workspace.sessions {
            sessionPopup.addItem(withTitle: session.title)
            sessionPopup.menu?.items.last?.representedObject = session.id
        }
    }

    @objc private func startShare() {
        guard !busy else { return }
        let eventType = NSApp.currentEvent?.type.rawValue ?? 0
        NSLog("HarnessShare startShare eventType=%ld", eventType)
        busy = true
        shareButton.isEnabled = false
        spinner.isHidden = false
        spinner.startAnimation(nil)
        let workspaceId = projectPopup.selectedItem?.representedObject as? String
        let rawSessionId = sessionPopup.selectedItem?.representedObject as? String
        let sessionId = rawSessionId?.isEmpty == false ? rawSessionId : nil
        statusLabel.stringValue = sessionId == nil ? "正在读取附件并准备新会话…" : "正在读取附件并添加到所选会话…"
        collect { result in
            switch result {
            case .failure(let error): self.finishWithError(error)
            case .success(let collected):
                ShareBridge.send(text: collected.text, files: collected.files, workspaceId: workspaceId, sessionId: sessionId) { result in
                    DispatchQueue.main.async {
                        switch result {
                        case .success(let response):
                            self.statusLabel.stringValue = response.draft == "ready" ? "✓ 已添加到会话，等待你补充要求…" : "附件已接收；请打开 Harness，草稿会自动恢复。"
                            ShareBridge.openHarness()
                            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                                self.extensionContext?.completeRequest(returningItems: [])
                            }
                        case .failure(let error): self.finishWithError(error)
                        }
                    }
                }
            }
        }
    }

    private func finishWithError(_ error: Error) {
        DispatchQueue.main.async {
            self.busy = false
            self.shareButton.isEnabled = true
            self.spinner.stopAnimation(nil)
            self.spinner.isHidden = true
            self.statusLabel.stringValue = error.localizedDescription
        }
    }

    enum LoadedValue {
        case text(String)
        case file(SharedFilePayload)
    }

    private func collect(completion: @escaping (Result<(text: String, files: [SharedFilePayload]), Error>) -> Void) {
        let group = DispatchGroup()
        let lock = NSLock()
        var textParts: [String] = []
        var files: [SharedFilePayload] = []
        var firstError: Error?
        let destination = ShareBridge.incomingDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)

        do {
            try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        } catch {
            completion(.failure(error)); return
        }

        for (index, provider) in providers.enumerated() {
            group.enter()
            load(provider, destination: destination, index: index) { result in
                lock.lock()
                switch result {
                case .success(let value):
                    switch value {
                    case .text(let text):
                        if !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { textParts.append(text) }
                    case .file(let file): files.append(file)
                    }
                case .failure(let error): firstError = firstError ?? error
                }
                lock.unlock()
                group.leave()
            }
        }

        group.notify(queue: .main) {
            if let firstError { completion(.failure(firstError)) }
            else if textParts.isEmpty && files.isEmpty { completion(.failure(ShareBridgeError.server("未能识别分享内容"))) }
            else { completion(.success((textParts.joined(separator: "\n\n"), files))) }
        }
    }

    private func load(_ provider: NSItemProvider, destination: URL, index: Int, completion: @escaping (Result<LoadedValue, Error>) -> Void) {
        if provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
            loadOriginalFileURL(provider, destination: destination, index: index) { result in
                switch result {
                case .success:
                    completion(result)
                case .failure:
                    self.loadRepresentations(provider, destination: destination, index: index, completion: completion)
                }
            }
        } else {
            loadRepresentations(provider, destination: destination, index: index, completion: completion)
        }
    }

    // loadFileRepresentation can return a generated ZIP named after its type,
    // while loadObject(ofClass:) returns the provider's original file URL.
    // Prefer that URL so two different source names never collapse to "Zip归档.zip".
    func loadOriginalFileURL(_ provider: NSItemProvider, destination: URL, index: Int, completion: @escaping (Result<LoadedValue, Error>) -> Void) {
        provider.loadObject(ofClass: NSURL.self) { value, error in
            if let error { completion(.failure(error)); return }
            do {
                guard let url = value as? URL else { throw ShareBridgeError.server("附件没有可读取的原始文件地址") }
                guard url.isFileURL else { completion(.success(.text(url.absoluteString))); return }
                if let referenced = try self.resolveDescriptor(url, destination: destination, index: index) {
                    completion(.success(referenced))
                } else {
                    completion(.success(.file(try self.copyToIncoming(url, destination: destination, index: index, preferredName: url.lastPathComponent))))
                }
            } catch {
                completion(.failure(error))
            }
        }
    }

    private func loadRepresentations(_ provider: NSItemProvider, destination: URL, index: Int, completion: @escaping (Result<LoadedValue, Error>) -> Void) {
        let primaryCandidates = [UTType.fileURL, UTType.url, UTType.plainText, UTType.image, UTType.movie, UTType.data]
        guard let primary = primaryCandidates.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) else {
            completion(.failure(ShareBridgeError.server("不支持此内容类型：\(provider.registeredTypeIdentifiers.joined(separator: ", "))")))
            return
        }
        let archive = UTType("public.zip-archive") ?? UTType.data
        let fileTypes = [archive, primary, UTType.image, UTType.movie, UTType.data, UTType.fileURL].reduce(into: [UTType]()) { result, type in
            if !result.contains(type), provider.hasItemConformingToTypeIdentifier(type.identifier) { result.append(type) }
        }
        loadFileRepresentations(provider, types: fileTypes, destination: destination, index: index) { result in
            switch result {
            case .success(let value): completion(.success(value))
            case .failure(let fileError):
                self.loadDataRepresentations(provider, types: fileTypes, destination: destination, index: index) { dataResult in
                    switch dataResult {
                    case .success(let value): completion(.success(value))
                    case .failure: self.loadItemFallback(provider, type: primary, destination: destination, index: index, priorError: fileError, completion: completion)
                    }
                }
            }
        }
    }

    private func loadFileRepresentations(_ provider: NSItemProvider, types: [UTType], destination: URL, index: Int, completion: @escaping (Result<LoadedValue, Error>) -> Void) {
        var remaining = types
        var lastError: Error?
        func next() {
            guard !remaining.isEmpty else {
                completion(.failure(lastError ?? ShareBridgeError.server("附件没有可读文件表示")))
                return
            }
            let type = remaining.removeFirst()
            provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, error in
                guard let url else {
                    lastError = lastError ?? error
                    next(); return
                }
                do {
                    // This URL is only guaranteed to remain valid inside the callback.
                    // Stage it immediately, including a referenced WeChat temporary ZIP.
                    if let referenced = try self.resolveDescriptor(url, destination: destination, index: index) {
                        completion(.success(referenced)); return
                    }
                    completion(.success(.file(try self.copyToIncoming(url, destination: destination, index: index, preferredName: provider.suggestedName))))
                } catch {
                    lastError = error
                    next()
                }
            }
        }
        next()
    }

    private func loadDataRepresentations(_ provider: NSItemProvider, types: [UTType], destination: URL, index: Int, completion: @escaping (Result<LoadedValue, Error>) -> Void) {
        var remaining = types.filter { $0 != .fileURL }
        var lastError: Error?
        func next() {
            guard !remaining.isEmpty else {
                completion(.failure(lastError ?? ShareBridgeError.server("附件没有可读数据表示")))
                return
            }
            let type = remaining.removeFirst()
            provider.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, error in
                guard let data else {
                    lastError = lastError ?? error
                    next(); return
                }
                do {
                    if type.conforms(to: .text), let text = String(data: data, encoding: .utf8) {
                        completion(.success(.text(text))); return
                   }
                   let url = try self.writeData(data, type: type, destination: destination, index: index)
                    defer { try? FileManager.default.removeItem(at: url) }
                   if let referenced = try self.resolveDescriptor(url, destination: destination, index: index) {
                       completion(.success(referenced)); return
                    }
                    completion(.success(.file(try self.copyToIncoming(url, destination: destination, index: index, preferredName: provider.suggestedName))))
                } catch {
                    lastError = error
                    next()
                }
            }
        }
        next()
    }

    private func loadItemFallback(_ provider: NSItemProvider, type: UTType, destination: URL, index: Int, priorError: Error, completion: @escaping (Result<LoadedValue, Error>) -> Void) {
        provider.loadItem(forTypeIdentifier: type.identifier, options: nil) { value, error in
            if let error { completion(.failure(error)); return }
            do {
                if let url = value as? URL {
                    if url.isFileURL {
                        if let referenced = try self.resolveDescriptor(url, destination: destination, index: index) {
                            completion(.success(referenced))
                        } else {
                            completion(.success(.file(try self.copyToIncoming(url, destination: destination, index: index, preferredName: provider.suggestedName))))
                        }
                    } else { completion(.success(.text(url.absoluteString))) }
                } else if let string = value as? String {
                    completion(.success(.text(string)))
                } else if let data = value as? Data {
                    if type.conforms(to: .text), let string = String(data: data, encoding: .utf8) {
                        completion(.success(.text(string)))
                   } else {
                       let url = try self.writeData(data, type: type, destination: destination, index: index)
                        defer { try? FileManager.default.removeItem(at: url) }
                       if let referenced = try self.resolveDescriptor(url, destination: destination, index: index) {
                           completion(.success(referenced))
                        } else {
                            completion(.success(.file(try self.copyToIncoming(url, destination: destination, index: index, preferredName: provider.suggestedName))))
                        }
                    }
               } else if let image = value as? NSImage {
                   guard let data = image.pngData() else { throw ShareBridgeError.server("图片转换失败") }
                   let url = try self.writeData(data, type: .png, destination: destination, index: index)
                    defer { try? FileManager.default.removeItem(at: url) }
                   completion(.success(.file(try self.copyToIncoming(url, destination: destination, index: index, preferredName: provider.suggestedName))))
                } else {
                    throw ShareBridgeError.server("无法读取 \(type.localizedDescription ?? type.identifier)：\(priorError.localizedDescription)")
                }
            } catch { completion(.failure(error)) }
        }
    }

    func resolveDescriptor(_ source: URL, destination: URL, index: Int) throws -> LoadedValue? {
        let accessing = source.startAccessingSecurityScopedResource()
        defer { if accessing { source.stopAccessingSecurityScopedResource() } }
        guard source.pathExtension.lowercased() == "dat", let data = try? Data(contentsOf: source, options: .mappedIfSafe), data.count <= 64 * 1024,
              let text = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
              let referencedURL = URL(string: text) else { return nil }
        if referencedURL.isFileURL {
            do {
                return .file(try copyToIncoming(referencedURL, destination: destination, index: index))
            } catch {
                throw ShareBridgeError.server("微信聊天记录临时文件无法复制（可能已过期）：\(referencedURL.lastPathComponent)")
            }
        }
        if referencedURL.scheme?.hasPrefix("http") == true { return .text(referencedURL.absoluteString) }
        return nil
    }

    private func writeData(_ data: Data, type: UTType, destination: URL, index: Int) throws -> URL {
        try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        let url = destination.appendingPathComponent("raw-\(index + 1).\(type.preferredFilenameExtension ?? "dat")")
        try data.write(to: url, options: .atomic)
        return url
    }

    func copyToIncoming(_ source: URL, destination: URL, index: Int, preferredName: String? = nil) throws -> SharedFilePayload {
        let accessing = source.startAccessingSecurityScopedResource()
        defer { if accessing { source.stopAccessingSecurityScopedResource() } }
        try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        let sourceName = source.lastPathComponent.isEmpty ? "shared-file" : source.lastPathComponent
        let requestedName = preferredName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let suggestedName = requestedName.isEmpty ? "" : URL(fileURLWithPath: requestedName).lastPathComponent
        var name = suggestedName.isEmpty ? sourceName : suggestedName
        if !suggestedName.isEmpty && URL(fileURLWithPath: name).pathExtension.isEmpty && !source.pathExtension.isEmpty {
            name += ".\(source.pathExtension)"
        }
        // The staging URL needs only a short unique name. The original display
        // name travels separately, so even a NAME_MAX source name stays safe.
        let target = destination.appendingPathComponent("\(index + 1)-attachment")
        if FileManager.default.fileExists(atPath: target.path) { try FileManager.default.removeItem(at: target) }
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: source.path, isDirectory: &isDirectory) else {
            throw ShareBridgeError.server("分享源文件已不可用：\(name)")
        }
        let result: URL
        if isDirectory.boolValue {
            result = target.appendingPathExtension("zip")
            try ZipWriter.writeFolder(source, to: result)
        } else {
            try FileManager.default.copyItem(at: source, to: target)
            result = target
        }
        var payloadName = name
        if isDirectory.boolValue && !name.lowercased().hasSuffix(".zip") {
            payloadName += ".zip"
        }
        let mime = UTType(filenameExtension: result.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        return SharedFilePayload(path: result.path, name: payloadName, mimeType: mime)
    }

    @objc private func cancel() {
        extensionContext?.cancelRequest(withError: NSError(domain: NSCocoaErrorDomain, code: NSUserCancelledError))
    }
}

private extension NSImage {
    func pngData() -> Data? {
        guard let tiff = tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff) else { return nil }
        return bitmap.representation(using: .png, properties: [:])
    }
}
