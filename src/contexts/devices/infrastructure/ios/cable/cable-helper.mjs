// @ts-check
/**
 * The small macOS program that reads the screen of an iPhone on the cable, the way QuickTime does, with public APIs only: nothing is installed or opened on the phone.
 * `<name> <frames per second>` writes JPEG images one after the other to stdout, and `<name> png` one PNG; a line on stderr says why it could not (`permission`, `missing`, `same-name`).
 * macOS names the capture device by the phone's name and gives no other link to it, so two phones with one name on the cable are refused instead of guessed.
 */
export const CABLE_SOURCE = String.raw`import AVFoundation
import CoreImage
import CoreMediaIO

func fail(_ reason: String) -> Never { FileHandle.standardError.write((reason + "\n").data(using: .utf8)!); exit(2) }
func turn(_ seconds: Double) { RunLoop.main.run(until: Date(timeIntervalSinceNow: seconds)) }
signal(SIGPIPE, SIG_DFL)

let arguments = CommandLine.arguments
guard arguments.count > 2 else { fail("usage") }
let still = arguments[2] == "png", rate = Double(arguments[2]) ?? 30
let wanted = arguments[1].replacingOccurrences(of: "_", with: " ")

var answer: Bool?
AVCaptureDevice.requestAccess(for: .video) { answer = $0 }
while answer == nil { turn(0.1) }
guard answer == true else { fail("permission") }

var address = CMIOObjectPropertyAddress(mSelector: CMIOObjectPropertySelector(kCMIOHardwarePropertyAllowScreenCaptureDevices), mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal), mElement: CMIOObjectPropertyElement(kCMIOObjectPropertyElementMain))
var allow: UInt32 = 1
CMIOObjectSetPropertyData(CMIOObjectID(kCMIOObjectSystemObject), &address, 0, nil, 4, &allow)

func phones() -> [AVCaptureDevice] {
  AVCaptureDevice.DiscoverySession(deviceTypes: [.external], mediaType: .muxed, position: .unspecified).devices.filter { $0.localizedName.replacingOccurrences(of: "_", with: " ") == wanted }
}
let limit = Date(timeIntervalSinceNow: 12)
while phones().isEmpty && Date() < limit { turn(0.1) }
turn(0.3)
let found = phones()
guard let phone = found.first else { fail("missing") }
guard found.count == 1 else { fail("same-name") }

final class Frames: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  let context = CIContext(), space = CGColorSpaceCreateDeviceRGB(), every: Double
  var next = 0.0
  init(rate: Double) { every = 1 / rate }
  func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
    let now = ProcessInfo.processInfo.systemUptime
    guard now >= next, let buffer = CMSampleBufferGetImageBuffer(sample) else { return }
    next = max(next + every, now - every)
    if still {
      guard let png = context.pngRepresentation(of: CIImage(cvPixelBuffer: buffer), format: .RGBA8, colorSpace: space) else { return }
      FileHandle.standardOutput.write(png)
      exit(0)
    }
    let quality = [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.7]
    guard let jpeg = context.jpegRepresentation(of: CIImage(cvPixelBuffer: buffer), colorSpace: space, options: quality) else { return }
    FileHandle.standardOutput.write(jpeg)
  }
}
let session = AVCaptureSession(), output = AVCaptureVideoDataOutput(), frames = Frames(rate: rate)
output.alwaysDiscardsLateVideoFrames = true
output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
output.setSampleBufferDelegate(frames, queue: DispatchQueue(label: "frames"))
guard let input = try? AVCaptureDeviceInput(device: phone), session.canAddInput(input), session.canAddOutput(output) else { fail("missing") }
session.addInput(input)
session.addOutput(output)
session.startRunning()
while phone.isConnected && getppid() != 1 { turn(0.5) }
fail("missing")
`;
