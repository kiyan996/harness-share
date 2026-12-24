import Foundation
import AppKit

let root = URL(fileURLWithPath: "/tmp/harness-share-zip-test")
let source = root.appendingPathComponent("source/示例文件夹", isDirectory: true)
let output = root.appendingPathComponent("output", isDirectory: true)
try? FileManager.default.removeItem(at: root)
try FileManager.default.createDirectory(at: source.appendingPathComponent("nested", isDirectory: true), withIntermediateDirectories: true)
try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
try "hello\n".write(to: source.appendingPathComponent("hello.txt"), atomically: true, encoding: .utf8)
try "沙箱 ZIP 测试\n".write(to: source.appendingPathComponent("nested/中文.txt"), atomically: true, encoding: .utf8)
let archive = output.appendingPathComponent("folder.zip")
try ZipWriter.writeFolder(source, to: archive)
let descriptor = root.appendingPathComponent("1-shared.dat")
try archive.absoluteString.write(to: descriptor, atomically: true, encoding: .utf8)
let resolver = ShareViewController()
guard let loaded = try resolver.resolveDescriptor(descriptor, destination: output, index: 1), case let .file(resolved) = loaded else {
  preconditionFailure("Descriptor did not resolve to a file")
}
precondition(resolved.name.hasSuffix(".zip"), "Descriptor must resolve to its referenced ZIP")
let resolvedData = try Data(contentsOf: URL(fileURLWithPath: resolved.path))
let originalData = try Data(contentsOf: archive)
precondition(resolvedData == originalData, "Referenced ZIP bytes changed during immediate copy")
print("SHARED_DAT_ZIP_COPY_PASS")

let temporaryZip = root.appendingPathComponent("Zip归档.zip")
try Data("original display name fixture".utf8).write(to: temporaryZip)
let originalName = "Quarterly-Report.zip"
let visible = try resolver.copyToIncoming(temporaryZip, destination: output, index: 2, preferredName: "Quarterly-Report")
precondition(visible.name == originalName, "Suggested name must replace the temporary display name and retain its extension")
precondition(URL(fileURLWithPath: visible.path).lastPathComponent == "3-attachment", "Staging URL must use a short independent indexed name")
let longName = String(repeating: "长", count: 200) + ".zip"
let longVisible = try resolver.copyToIncoming(temporaryZip, destination: output, index: 3, preferredName: longName)
precondition(longVisible.name == longName, "Long display names must remain complete")
print("ORIGINAL_DISPLAY_NAME_PASS")

let nearLimitName = String(repeating: "a", count: 240) + ".zip"
let nearLimitSource = root.appendingPathComponent(nearLimitName)
try Data("near NAME_MAX fixture".utf8).write(to: nearLimitSource)
let nearLimitVisible = try resolver.copyToIncoming(nearLimitSource, destination: output, index: 4, preferredName: nearLimitName)
precondition(nearLimitVisible.name == nearLimitName, "A real near-NAME_MAX source name must remain complete")
precondition(URL(fileURLWithPath: nearLimitVisible.path).lastPathComponent == "5-attachment", "The staging prefix must not push a near-NAME_MAX source over the limit")
print("NEAR_NAME_MAX_SOURCE_PASS")

let dottedDirectory = root.appendingPathComponent("QA-R1-Fiction.folder.v1", isDirectory: true)
try FileManager.default.createDirectory(at: dottedDirectory, withIntermediateDirectories: true)
try "dotted directory fixture".write(to: dottedDirectory.appendingPathComponent("fixture.txt"), atomically: true, encoding: .utf8)
let dottedArchive = try resolver.copyToIncoming(dottedDirectory, destination: output, index: 5)
precondition(dottedArchive.name == "QA-R1-Fiction.folder.v1.zip", "Dots in a directory name must not be removed as an extension")
precondition(URL(fileURLWithPath: dottedArchive.path).lastPathComponent == "6-attachment.zip", "Directory staging and display names must remain independent")
print("DOTTED_DIRECTORY_NAME_PASS")

let legacyTargets = #"{"ok":true,"workspaces":[{"id":"desktop","title":"Desktop","path":"/tmp","sessions":[]}]}"#.data(using: .utf8)!
let decodedLegacy = try JSONDecoder().decode(ShareTargetCatalog.self, from: legacyTargets)
precondition(decodedLegacy.version == 1 && decodedLegacy.workspaces.count == 1)
let currentTargets = #"{"ok":true,"version":1,"workspaces":[]}"#.data(using: .utf8)!
let decodedCurrent = try JSONDecoder().decode(ShareTargetCatalog.self, from: currentTargets)
precondition(decodedCurrent.version == 1)
let missingPathTargets = #"{"ok":true,"version":1,"workspaces":[{"id":"desktop","title":"Desktop","sessions":[{"id":"session-1","title":"测试会话","updatedAt":1,"running":false}]}]}"#.data(using: .utf8)!
let decodedMissingPath = try JSONDecoder().decode(ShareTargetCatalog.self, from: missingPathTargets)
precondition(decodedMissingPath.workspaces.count == 1)
precondition(decodedMissingPath.workspaces[0].path.isEmpty)
precondition(decodedMissingPath.workspaces[0].sessions.first?.id == "session-1")
print("TARGETS_MISSING_PATH_DECODE_PASS")
print("TARGETS_COMPAT_DECODE_PASS")

let providerSource = root.appendingPathComponent("QA-V10-Fiction-Refresh.zip")
try Data("provider URL display name fixture".utf8).write(to: providerSource)
guard let originalProvider = NSItemProvider(contentsOf: providerSource) else {
  preconditionFailure("NSItemProvider must accept the fixture file URL")
}
let providerDone = DispatchSemaphore(value: 0)
resolver.loadOriginalFileURL(originalProvider, destination: output, index: 6) { result in
  switch result {
  case .failure(let error):
    preconditionFailure("Original provider URL failed: \(error)")
  case .success(.text):
    preconditionFailure("A local provider file must not become text")
  case .success(.file(let payload)):
    precondition(payload.name == "QA-V10-Fiction-Refresh.zip", "The original provider URL name must survive")
    precondition(URL(fileURLWithPath: payload.path).lastPathComponent == "7-attachment", "Provider staging must remain short and independent")
    precondition((try? Data(contentsOf: URL(fileURLWithPath: payload.path))) == (try? Data(contentsOf: providerSource)), "Provider bytes must remain identical")
  }
  providerDone.signal()
}
precondition(providerDone.wait(timeout: .now() + 15) == .success, "Original provider URL loading timed out")
print("ORIGINAL_FILE_URL_OBJECT_PASS")

guard let descriptorProvider = NSItemProvider(contentsOf: descriptor) else {
  preconditionFailure("NSItemProvider must accept the descriptor URL")
}
let descriptorDone = DispatchSemaphore(value: 0)
resolver.loadOriginalFileURL(descriptorProvider, destination: output, index: 7) { result in
  switch result {
  case .failure(let error):
    preconditionFailure("Provider descriptor failed: \(error)")
  case .success(.text):
    preconditionFailure("A descriptor must resolve to its referenced file, not text")
  case .success(.file(let payload)):
    precondition(payload.name == "folder.zip", "Descriptor must preserve the referenced ZIP name")
    precondition(URL(fileURLWithPath: payload.path).lastPathComponent == "8-attachment")
    precondition((try? Data(contentsOf: URL(fileURLWithPath: payload.path))) == originalData, "Descriptor bytes must match the referenced ZIP")
  }
  descriptorDone.signal()
}
precondition(descriptorDone.wait(timeout: .now() + 15) == .success, "Provider descriptor loading timed out")
print("LOAD_OBJECT_DAT_DESCRIPTOR_PASS")
print(archive.path)
