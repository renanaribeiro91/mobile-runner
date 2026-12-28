// @ts-check
import { FRAMEWORKS } from './wifi-screen.constants.mjs';
/**
 * The small macOS program that shows an iPhone on the same Wi-Fi. It asks the phone for its own pictures through the service Xcode uses to take a screenshot (Instruments), over the way
 * CoreDevice keeps to a paired phone: that way belongs to macOS, so the app's Local Network permission and a VPN do not stand between them, and nothing is opened on the phone.
 * `<CoreDevice id> live` writes JPEG images one after the other to stdout, and `<CoreDevice id> png` one PNG; stderr says why it could not, and gets an empty line each second while a picture arrives.
 * CoreDevice comes with Xcode and has no public header: WIFI_FILES declares only what the program calls.
 */
const TARGET = `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macos14.0`;

/** What the compiler is told besides the source; `directory` is where the source and WIFI_FILES are. @param {string} directory */
export const WIFI_ARGS = directory => ['-target', TARGET, '-I', directory, '-F', FRAMEWORKS, '-framework', 'CoreDevice', '-Xlinker', '-rpath', '-Xlinker', FRAMEWORKS];

export const WIFI_FILES = { 'CoreDevice.swiftinterface': `// swift-interface-format-version: 1.0
// swift-compiler-version: swift-driver version: 1.148.6 Apple Swift version 6.3.2 (swiftlang-6.3.2.1.108 clang-2100.1.1.101)
// swift-module-flags: -target ${TARGET} -enable-library-evolution -swift-version 5 -module-name CoreDevice
import Foundation
import Swift
public protocol CoreDeviceServiceConnection {
}
public struct CoreDeviceService {
  public static var sharedConnection: any CoreDevice.CoreDeviceServiceConnection { get }
}
public struct DevicePreparedness {
  public static var developerDiskImageServicesEnabled: CoreDevice.DevicePreparedness { get }
}
public struct UsageAssertionOptions {
  public init(requiredPreparedness: CoreDevice.DevicePreparedness)
}
open class DeviceUsageAssertion {
  @objc deinit
}
open class RemoteDevice {
  final public func acquireDeviceUsageAssertion(withReason: Swift.String, options: CoreDevice.UsageAssertionOptions) async throws -> CoreDevice.DeviceUsageAssertion
  open var deviceIdentifier: Foundation.UUID { get set }
  open func fileHandle(toServiceNamed: Swift.String) async throws -> Foundation.FileHandle
  @objc deinit
}
open class DeviceManager {
  public init(serviceConnection: any CoreDevice.CoreDeviceServiceConnection)
  final public func allDevices() -> [CoreDevice.RemoteDevice]
  @objc deinit
}
` };

export const WIFI_SOURCE = String.raw`import CoreDevice
import CoreImage
import Foundation

func fail(_ reason: String) -> Never { FileHandle.standardError.write((reason + "\n").data(using: .utf8)!); exit(2) }
signal(SIGPIPE, SIG_DFL)

var beat = Date()
struct Channel {
  let file: FileHandle
  func archive(_ value: Any) -> Data { try! NSKeyedArchiver.archivedData(withRootObject: value, requiringSecureCoding: false) }
  func int<T: FixedWidthInteger>(_ value: T) -> Data { withUnsafeBytes(of: value.littleEndian) { Data($0) } }
  func send(_ id: UInt32, channel: Int32, _ selector: String, _ arguments: [Data] = [], reply: Bool = true) throws {
    var values = Data()
    for argument in arguments { values += int(UInt32(10)) + argument }
    if !arguments.isEmpty { values = int(UInt64(0x1f0)) + int(UInt64(values.count)) + values }
    let name = archive(selector)
    let body = int(UInt32(2)) + int(UInt32(values.count)) + int(UInt64(values.count + name.count)) + values + name
    let header = int(UInt32(0x1F3D5B79)) + int(UInt32(32)) + int(UInt16(0)) + int(UInt16(1)) + int(UInt32(body.count)) + int(id) + int(UInt32(0)) + int(channel) + int(UInt32(reply ? 1 : 0))
    try file.write(contentsOf: header + body)
  }
  func object(_ value: Any) -> Data { let data = archive(value); return int(UInt32(2)) + int(UInt32(data.count)) + data }
  func number(_ value: Int32) -> Data { int(UInt32(3)) + int(value) }
  func exactly(_ count: Int) throws -> Data {
    var data = Data(capacity: count)
    while data.count < count {
      guard let more = try file.read(upToCount: min(1 << 18, count - data.count)), !more.isEmpty else { throw CocoaError(.fileReadUnknown) }
      data += more
      if beat.timeIntervalSinceNow < -1 { beat = Date(); FileHandle.standardError.write("\n".data(using: .utf8)!) }
    }
    return data
  }
  func answer(to wanted: UInt32) throws -> Data {
    var parts: [UInt32: Data] = [:]
    while true {
      let head = try exactly(32)
      func at<T: FixedWidthInteger>(_ offset: Int, _ type: T.Type) -> T { head.withUnsafeBytes { T(littleEndian: $0.loadUnaligned(fromByteOffset: offset, as: type)) } }
      let part = at(8, UInt16.self), of = at(10, UInt16.self), size = Int(at(12, UInt32.self)), id = at(16, UInt32.self), turn = at(20, UInt32.self)
      if of > 1 && part == 0 { parts[id] = Data(); continue }
      var body = try exactly(size)
      if of > 1 { parts[id, default: Data()] += body; if part < of - 1 { continue }; body = parts.removeValue(forKey: id)! }
      guard id == wanted, turn > 0 else { continue }
      let skip = Int(body.withUnsafeBytes { UInt32(littleEndian: $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self)) })
      return body.dropFirst(16 + skip)
    }
  }
}

guard CommandLine.arguments.count > 2, let wanted = UUID(uuidString: CommandLine.arguments[1]) else { fail("usage") }
let still = CommandLine.arguments[2] == "png"
let manager = DeviceManager(serviceConnection: CoreDeviceService.sharedConnection)
var hold: DeviceUsageAssertion?
Task {
  do {
    var found: RemoteDevice?
    let limit = Date(timeIntervalSinceNow: 8)
    while found == nil && Date() < limit {
      found = manager.allDevices().first { $0.deviceIdentifier == wanted }
      if found == nil { try await Task.sleep(nanoseconds: 20_000_000) }
    }
    guard let phone = found else { fail("missing") }
    hold = try await phone.acquireDeviceUsageAssertion(withReason: "Mobile Runner", options: UsageAssertionOptions(requiredPreparedness: .developerDiskImageServicesEnabled))
    let file = try await phone.fileHandle(toServiceNamed: "com.apple.instruments.dtservicehub")
    _ = fcntl(file.fileDescriptor, F_SETFL, fcntl(file.fileDescriptor, F_GETFL) & ~O_NONBLOCK)
    let channel = Channel(file: file)
    try channel.send(1, channel: 0, "_notifyOfPublishedCapabilities:", [channel.object(["com.apple.private.DTXBlockCompression": 0, "com.apple.private.DTXConnection": 1])], reply: false)
    try channel.send(2, channel: 0, "_requestChannelWithCode:identifier:", [channel.number(1), channel.object("com.apple.instruments.server.services.screenshot")])
    _ = try channel.answer(to: 2)
    let context = CIContext(), space = CGColorSpaceCreateDeviceRGB(), quality = [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.7]
    var id: UInt32 = 3, last = Data(), shown = Data()
    while true {
      let asked = Date()
      try channel.send(id, channel: 1, "takeScreenshot")
      let reply = try channel.answer(to: id); id += 1
      guard let picture = try NSKeyedUnarchiver.unarchivedObject(ofClass: NSData.self, from: reply) as Data? else { fail("picture") }
      if picture != last {
        guard let image = CIImage(data: picture) else { fail("picture") }
        if still {
          guard let png = context.pngRepresentation(of: image, format: .RGBA8, colorSpace: space) else { fail("picture") }
          FileHandle.standardOutput.write(png)
          exit(0)
        }
        guard let jpeg = context.jpegRepresentation(of: image, colorSpace: space, options: quality) else { fail("picture") }
        (last, shown) = (picture, jpeg)
      } else {
        // Each picture is whole, even of a screen that did not move: asking without a rest would take the Wi-Fi from the other phones.
        try await Task.sleep(nanoseconds: UInt64(min(0.5, Date().timeIntervalSince(asked)) * 1_000_000_000))
      }
      FileHandle.standardOutput.write(shown)
    }
  } catch { fail("error " + String(describing: error).prefix(400)) }
}
func followParent() { DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if getppid() == 1 { exit(0) }; followParent() } }
followParent()
dispatchMain()
`;
