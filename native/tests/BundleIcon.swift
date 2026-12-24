import AppKit
import Foundation

_ = NSApplication.shared
let bundlePath = CommandLine.arguments[1]
let output = CommandLine.arguments[2]
let image = NSWorkspace.shared.icon(forFile: bundlePath)
guard let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      let png = bitmap.representation(using: .png, properties: [:]) else {
  print("BUNDLE_ICON_MISSING")
  exit(1)
}
try png.write(to: URL(fileURLWithPath: output))
print("BUNDLE_ICON_PRESENT \(NSStringFromSize(image.size)): \(output)")
