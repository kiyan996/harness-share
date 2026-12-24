import Foundation

@main
struct TargetsLive {
    static func main() {
        let semaphore = DispatchSemaphore(value: 0)
        var exitCode: Int32 = 1
        ShareBridge.targets { result in
            defer { semaphore.signal() }
            switch result {
            case .success(let catalog):
                precondition(catalog.version == 1)
                precondition(catalog.workspaces.contains(where: { $0.title == "Desktop" }))
                print("LIVE_TARGETS_DECODE_PASS workspaces=\(catalog.workspaces.count)")
                exitCode = 0
            case .failure(let error):
                print("LIVE_TARGETS_DECODE_FAIL \(error.localizedDescription)")
            }
        }
        if semaphore.wait(timeout: .now() + 20) == .timedOut {
            print("LIVE_TARGETS_DECODE_TIMEOUT")
        }
        exit(exitCode)
    }
}
