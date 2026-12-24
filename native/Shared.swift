import Foundation
import AppKit

struct HarnessShareConfiguration: Codable {
    var token: String
    var port: Int
}

struct SharedFilePayload: Codable {
    let path: String
    let name: String
    let mimeType: String
}

struct ShareRequestPayload: Codable {
    let id: String
    let text: String
    let sourceApp: String
    let files: [SharedFilePayload]
    let clientTimeZone: String
    let workspaceId: String?
    let sessionId: String?
}

struct ShareResponsePayload: Decodable {
    let ok: Bool
    let sessionId: String?
    let title: String?
    let fileCount: Int?
    let draft: String?
    let error: String?
}

struct ShareTargetSession: Decodable {
    let id: String
    let title: String
}

struct ShareTargetWorkspace: Decodable {
    let id: String
    let title: String
    let path: String
    let sessions: [ShareTargetSession]

    private enum CodingKeys: String, CodingKey { case id, title, path, sessions }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        title = try container.decode(String.self, forKey: .title)
        // DSH 0.4.0 and older Host versions can omit this display-only field.
        path = try container.decodeIfPresent(String.self, forKey: .path) ?? ""
        sessions = try container.decodeIfPresent([ShareTargetSession].self, forKey: .sessions) ?? []
    }
}

struct ShareTargetCatalog: Decodable {
    let version: Int
    let workspaces: [ShareTargetWorkspace]

    private enum CodingKeys: String, CodingKey { case version, workspaces }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        // 0.5.0 Host omitted version. It is metadata, not a reason to discard
        // the entire project catalog; default that compatible response to v1.
        version = try container.decodeIfPresent(Int.self, forKey: .version) ?? 1
        workspaces = try container.decodeIfPresent([ShareTargetWorkspace].self, forKey: .workspaces) ?? []
    }
}

enum ShareBridgeError: LocalizedError {
    case missingConfiguration
    case invalidServer
    case server(String)

    var errorDescription: String? {
        switch self {
        case .missingConfiguration:
            return "尚未生成本机连接配置。请先启动 DeepSeek Harness，并确认 Harness Share 插件已启用。"
        case .invalidServer:
            return "无法连接本机 Harness Share 接收器。"
        case .server(let message):
            return message
        }
    }
}

enum ShareBridge {
    static var supportDirectory: URL {
        // The extension is sandboxed; use its stable container as the narrow shared
        // directory. The non-sandboxed Host can read it without an App Group/Team ID.
        let suffix = "Library/Containers/dev.harness-share.macos.share-extension/Data"
        let home = FileManager.default.homeDirectoryForCurrentUser
        let container = home.path.hasSuffix(suffix) ? home : home.appendingPathComponent(suffix, isDirectory: true)
        return container
            .appendingPathComponent("Library/Application Support/HarnessShare", isDirectory: true)
    }

    static var incomingDirectory: URL {
        supportDirectory.appendingPathComponent("incoming", isDirectory: true)
    }

    static func configuration() throws -> HarnessShareConfiguration {
        let url = supportDirectory.appendingPathComponent("config.json")
        guard let data = try? Data(contentsOf: url) else { throw ShareBridgeError.missingConfiguration }
        return try JSONDecoder().decode(HarnessShareConfiguration.self, from: data)
    }

    static func health(completion: @escaping (Result<String, Error>) -> Void) {
        do {
            let config = try configuration()
            guard let url = URL(string: "http://127.0.0.1:\(config.port)/health") else {
                completion(.failure(ShareBridgeError.invalidServer)); return
            }
            var request = URLRequest(url: url, timeoutInterval: 15)
            request.setValue("Bearer \(config.token)", forHTTPHeaderField: "Authorization")
            URLSession.shared.dataTask(with: request) { data, response, error in
                if let error { completion(.failure(error)); return }
                guard let http = response as? HTTPURLResponse, http.statusCode == 200,
                      let data, let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      object["ok"] as? Bool == true else {
                    completion(.failure(ShareBridgeError.invalidServer)); return
                }
                completion(.success("已连接 Harness Share 插件"))
            }.resume()
        } catch {
            completion(.failure(error))
        }
    }

    static func targets(completion: @escaping (Result<ShareTargetCatalog, Error>) -> Void) {
        do {
            let config = try configuration()
            guard let url = URL(string: "http://127.0.0.1:\(config.port)/v1/targets") else {
                completion(.failure(ShareBridgeError.invalidServer)); return
            }
            var request = URLRequest(url: url, timeoutInterval: 15)
            request.setValue("Bearer \(config.token)", forHTTPHeaderField: "Authorization")
            URLSession.shared.dataTask(with: request) { data, response, error in
                if let error { completion(.failure(error)); return }
                guard let data, (response as? HTTPURLResponse)?.statusCode == 200 else {
                    completion(.failure(ShareBridgeError.invalidServer)); return
                }
                do { completion(.success(try JSONDecoder().decode(ShareTargetCatalog.self, from: data))) }
                catch { completion(.failure(error)) }
            }.resume()
        } catch {
            completion(.failure(error))
        }
    }

    static func send(text: String, files: [SharedFilePayload], workspaceId: String? = nil, sessionId: String? = nil, completion: @escaping (Result<ShareResponsePayload, Error>) -> Void) {
        do {
            let config = try configuration()
            guard let url = URL(string: "http://127.0.0.1:\(config.port)/v1/share") else {
                completion(.failure(ShareBridgeError.invalidServer)); return
            }
            let payload = ShareRequestPayload(
                id: UUID().uuidString,
                text: text,
                sourceApp: "macOS 分享菜单",
                files: files,
                clientTimeZone: TimeZone.current.identifier,
                workspaceId: workspaceId,
                sessionId: sessionId
            )
            var request = URLRequest(url: url, timeoutInterval: 120)
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.setValue("Bearer \(config.token)", forHTTPHeaderField: "Authorization")
            request.httpBody = try JSONEncoder().encode(payload)
            URLSession.shared.dataTask(with: request) { data, response, error in
                if let error { completion(.failure(error)); return }
                guard let data else { completion(.failure(ShareBridgeError.invalidServer)); return }
                do {
                    let decoded = try JSONDecoder().decode(ShareResponsePayload.self, from: data)
                    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                    if decoded.ok, status == 200 {
                        completion(.success(decoded))
                    } else {
                        completion(.failure(ShareBridgeError.server(decoded.error ?? "Harness 返回错误（HTTP \(status)）")))
                    }
                } catch {
                    completion(.failure(ShareBridgeError.invalidServer))
                }
            }.resume()
        } catch {
            completion(.failure(error))
        }
    }

    static func openHarness() {
        guard let url = URL(string: "dsh://open") else { return }
        NSWorkspace.shared.open(url)
    }
}
