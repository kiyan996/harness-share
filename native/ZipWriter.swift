import Foundation

/// Small ZIP32 (stored/no-compression) writer for sandboxed Finder folder shares.
/// It avoids spawning /usr/bin/ditto, which App Sandbox does not permit.
enum ZipWriter {
    private struct Entry {
        let name: Data
        let crc: UInt32
        let size: UInt32
        let offset: UInt32
        let directory: Bool
        let dosTime: UInt16
        let dosDate: UInt16
    }

    private static let crcTable: [UInt32] = (0..<256).map { index in
        var value = UInt32(index)
        for _ in 0..<8 { value = (value & 1) != 0 ? 0xEDB88320 ^ (value >> 1) : value >> 1 }
        return value
    }

    private static func crc32(_ data: Data) -> UInt32 {
        var crc: UInt32 = 0xFFFFFFFF
        for byte in data { crc = crcTable[Int((crc ^ UInt32(byte)) & 0xFF)] ^ (crc >> 8) }
        return crc ^ 0xFFFFFFFF
    }

    private static func append<T: FixedWidthInteger>(_ value: T, to data: inout Data) {
        var little = value.littleEndian
        withUnsafeBytes(of: &little) { data.append(contentsOf: $0) }
    }

    private static func dosTimestamp() -> (time: UInt16, date: UInt16) {
        let c = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date())
        let year = max(1980, min(2107, c.year ?? 1980))
        return (
            UInt16((c.hour ?? 0) << 11 | (c.minute ?? 0) << 5 | (c.second ?? 0) / 2),
            UInt16((year - 1980) << 9 | (c.month ?? 1) << 5 | (c.day ?? 1))
        )
    }

    static func writeFolder(_ folder: URL, to destination: URL) throws {
        let source = folder.standardizedFileURL.resolvingSymlinksInPath()
        let rootName = source.lastPathComponent.isEmpty ? "Shared Folder" : source.lastPathComponent
        var urls = [source]
        if let enumerator = FileManager.default.enumerator(
            at: source,
            includingPropertiesForKeys: [.isDirectoryKey, .isSymbolicLinkKey],
            options: []
        ) {
            for case let url as URL in enumerator { urls.append(url) }
        }
        guard urls.count <= Int(UInt16.max) else { throw ShareBridgeError.server("文件夹项目过多，请先压缩后再分享") }

        guard FileManager.default.createFile(atPath: destination.path, contents: nil) else {
            throw ShareBridgeError.server("无法创建文件夹压缩包")
        }
        let handle = try FileHandle(forWritingTo: destination)
        defer { try? handle.close() }
        var entries: [Entry] = []
        var offset: UInt64 = 0
        let stamp = dosTimestamp()
        let sourceComponents = source.pathComponents

        for item in urls {
            let url = item.standardizedFileURL.resolvingSymlinksInPath()
            let values = try url.resourceValues(forKeys: [.isDirectoryKey, .isSymbolicLinkKey])
            if values.isSymbolicLink == true { continue }
            let isDirectory = values.isDirectory == true
            let components = url.pathComponents
            guard components.starts(with: sourceComponents) else { throw ShareBridgeError.server("文件夹路径超出分享范围") }
            let relativeComponents = components.dropFirst(sourceComponents.count)
            let relative = ([rootName] + relativeComponents).joined(separator: "/") + (isDirectory ? "/" : "")
            guard let name = relative.data(using: .utf8), name.count <= Int(UInt16.max) else {
                throw ShareBridgeError.server("文件夹中存在无法编码的路径")
            }
            let bytes = isDirectory ? Data() : try Data(contentsOf: url, options: .mappedIfSafe)
            guard bytes.count <= Int(UInt32.max), offset <= UInt64(UInt32.max) else {
                throw ShareBridgeError.server("文件夹超过 ZIP32 的 4 GB 限制，请先使用 Finder 压缩为 ZIP64")
            }
            let crc = crc32(bytes)
            let size = UInt32(bytes.count)
            let localOffset = UInt32(offset)
            var header = Data()
            append(UInt32(0x04034B50), to: &header)
            append(UInt16(20), to: &header)
            append(UInt16(0x0800), to: &header) // UTF-8 names
            append(UInt16(0), to: &header) // stored, no compression
            append(stamp.time, to: &header)
            append(stamp.date, to: &header)
            append(crc, to: &header)
            append(size, to: &header)
            append(size, to: &header)
            append(UInt16(name.count), to: &header)
            append(UInt16(0), to: &header)
            header.append(name)
            try handle.write(contentsOf: header)
            try handle.write(contentsOf: bytes)
            entries.append(Entry(name: name, crc: crc, size: size, offset: localOffset, directory: isDirectory, dosTime: stamp.time, dosDate: stamp.date))
            offset += UInt64(header.count + bytes.count)
        }

        let centralOffset = offset
        for entry in entries {
            var central = Data()
            append(UInt32(0x02014B50), to: &central)
            append(UInt16(20), to: &central)
            append(UInt16(20), to: &central)
            append(UInt16(0x0800), to: &central)
            append(UInt16(0), to: &central)
            append(entry.dosTime, to: &central)
            append(entry.dosDate, to: &central)
            append(entry.crc, to: &central)
            append(entry.size, to: &central)
            append(entry.size, to: &central)
            append(UInt16(entry.name.count), to: &central)
            append(UInt16(0), to: &central)
            append(UInt16(0), to: &central)
            append(UInt16(0), to: &central)
            append(UInt16(0), to: &central)
            append(UInt32(entry.directory ? 0x10 : 0), to: &central)
            append(entry.offset, to: &central)
            central.append(entry.name)
            try handle.write(contentsOf: central)
            offset += UInt64(central.count)
        }
        let centralSize = offset - centralOffset
        guard centralOffset <= UInt64(UInt32.max), centralSize <= UInt64(UInt32.max) else {
            throw ShareBridgeError.server("压缩包目录超过 ZIP32 限制")
        }
        var end = Data()
        append(UInt32(0x06054B50), to: &end)
        append(UInt16(0), to: &end)
        append(UInt16(0), to: &end)
        append(UInt16(entries.count), to: &end)
        append(UInt16(entries.count), to: &end)
        append(UInt32(centralSize), to: &end)
        append(UInt32(centralOffset), to: &end)
        append(UInt16(0), to: &end)
        try handle.write(contentsOf: end)
    }
}
