import AppKit

_ = NSApplication.shared
func probe(_ label: String, _ items: [Any]) -> Bool {
    let services = NSSharingService.sharingServices(forItems: items)
    print("\(label): \(services.map(\.title).joined(separator: ", "))")
    return services.contains(where: { $0.title == "Harness" })
}

let textPresent = probe("text", ["Harness Share system-service probe"])
let fileURL = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "/tmp/harness-share-probe.txt")
let filePresent = probe("file", [fileURL])
print("HARNESS_TEXT_SHARE_\(textPresent ? "PRESENT" : "MISSING")")
print("HARNESS_FILE_SHARE_\(filePresent ? "PRESENT" : "MISSING")")
if !filePresent { exit(1) }
