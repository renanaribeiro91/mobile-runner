// @ts-check
import { execFile } from '../../../../../shared/process/execution/child/child.mjs';
import { createHash } from 'node:crypto';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/binary/resolve-binary.mjs';
import { toolchainRoot } from '../../../../toolchain/infrastructure/environment/tools/toolchains.mjs';
import { COMPILE_MS } from './mirroring-helper.constants.mjs';

/**
 * The small macOS program that sees and drives the iPhone Mirroring window. It uses only public APIs: `CGWindowList` to find the window, Vision to read the text
 * of an image, and `CGEvent` (posted on the HID tap) for the mouse and keyboard, so it works with the Accessibility permission and breaks with no private symbol.
 * It prints one JSON line per command: `state`, `ocr <png>`, `click x y holdMs`, `drag x1 y1 x2 y2 ms`, `scroll x y dy dx`, `text` (the text comes on stdin),
 * `key <name>`. Every coordinate is a point of the Mac's screen. Input brings the Mirroring app forward and puts the pointer back where it was.
 */
export const MIRROR_SOURCE = String.raw`import AppKit
import ApplicationServices
import Vision

setvbuf(stdout, nil, _IOLBF, 0)
func emit(_ value: Any) {
  guard let data = try? JSONSerialization.data(withJSONObject: value), let line = String(data: data, encoding: .utf8) else { exit(3) }
  print(line)
}
func fail(_ message: String) -> Never { FileHandle.standardError.write((message + "\n").data(using: .utf8)!); exit(2) }

let arguments = Array(CommandLine.arguments.dropFirst())
guard let command = arguments.first else { fail("no command") }
func number(_ index: Int) -> Double { index < arguments.count ? Double(arguments[index]) ?? 0 : 0 }

let bundleId = "com.apple.ScreenContinuity"
func application() -> NSRunningApplication? { NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first }

func window(of app: NSRunningApplication) -> [String: Any]? {
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  for item in list where (item[kCGWindowOwnerPID as String] as? Int) == Int(app.processIdentifier) && (item[kCGWindowLayer as String] as? Int) == 0 {
    guard let bounds = item[kCGWindowBounds as String] as? [String: Any], let id = item[kCGWindowNumber as String] as? Int else { continue }
    let w = (bounds["Width"] as? Double) ?? 0, h = (bounds["Height"] as? Double) ?? 0
    if w < 50 || h < 50 { continue }
    return ["windowId": id, "x": (bounds["X"] as? Double) ?? 0, "y": (bounds["Y"] as? Double) ?? 0, "w": w, "h": h]
  }
  return nil
}

func post(_ event: CGEvent?) { event?.post(tap: .cghidEventTap) }
func mouse(_ type: CGEventType, _ x: Double, _ y: Double) {
  post(CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: CGPoint(x: x, y: y), mouseButton: .left))
}
func sleepMs(_ ms: Double) { usleep(UInt32(max(0, ms) * 1000)) }

func withMirroringForward(_ body: () -> Void) {
  guard let app = application(), window(of: app) != nil else { fail("not-ready") }
  let origin = CGEvent(source: nil)?.location ?? .zero
  app.activate(options: [])
  sleepMs(300)
  body()
  CGWarpMouseCursorPosition(origin)
}

switch command {
case "state":
  guard let app = application() else { emit(["running": false, "window": NSNull(), "screenCapture": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted()]); break }
  let found: Any = window(of: app).map { $0 as Any } ?? NSNull()
  emit(["running": true, "window": found, "screenCapture": CGPreflightScreenCaptureAccess(), "accessibility": AXIsProcessTrusted()])
case "ocr":
  guard arguments.count > 1, let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: arguments[1]) as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { fail("image") }
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.usesLanguageCorrection = true
  request.automaticallyDetectsLanguage = true
  do { try VNImageRequestHandler(cgImage: image).perform([request]) } catch { fail("vision") }
  let items: [[String: Any]] = (request.results ?? []).compactMap { observation in
    guard let best = observation.topCandidates(1).first else { return nil }
    let box = observation.boundingBox
    return ["text": best.string, "confidence": Double(best.confidence), "x": Double(box.origin.x), "y": Double(box.origin.y), "w": Double(box.size.width), "h": Double(box.size.height)]
  }
  emit(["width": image.width, "height": image.height, "items": items])
case "click":
  let x = number(1), y = number(2), hold = number(3)
  withMirroringForward {
    mouse(.mouseMoved, x, y); sleepMs(40)
    mouse(.leftMouseDown, x, y); sleepMs(hold > 0 ? hold : 60)
    mouse(.leftMouseUp, x, y)
  }
  emit(["ok": true])
case "drag":
  let x1 = number(1), y1 = number(2), x2 = number(3), y2 = number(4), ms = max(number(5), 120), steps = 24.0
  withMirroringForward {
    mouse(.mouseMoved, x1, y1); sleepMs(40)
    mouse(.leftMouseDown, x1, y1); sleepMs(80)
    for step in 1...Int(steps) {
      let t = Double(step) / steps
      mouse(.leftMouseDragged, x1 + (x2 - x1) * t, y1 + (y2 - y1) * t); sleepMs(ms / steps)
    }
    mouse(.leftMouseUp, x2, y2)
  }
  emit(["ok": true])
case "scroll":
  let x = number(1), y = number(2), dy = Int32(number(3)), dx = Int32(number(4))
  withMirroringForward {
    mouse(.mouseMoved, x, y); sleepMs(60)
    post(CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0))
    sleepMs(120)
  }
  emit(["ok": true])
case "text":
  let text = String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) ?? ""
  withMirroringForward {
    var units = Array(text.utf16)
    while !units.isEmpty {
      let chunk = Array(units.prefix(16)); units.removeFirst(chunk.count)
      for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
        event?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
        post(event)
      }
      sleepMs(30)
    }
  }
  emit(["ok": true])
case "key":
  let keys: [String: (CGKeyCode, Bool)] = ["enter": (36, false), "delete": (51, false), "tab": (48, false), "escape": (53, false), "home": (18, true), "apps": (19, true), "search": (20, true), "selectall": (0, true)]
  guard arguments.count > 1, let (code, command) = keys[arguments[1]] else { fail("key") }
  withMirroringForward {
    for down in [true, false] {
      let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
      if command { event?.flags = .maskCommand }
      post(event)
    }
    sleepMs(60)
  }
  emit(["ok": true])
default:
  fail("unknown command")
}
`;

/** Where the compiled helper lives: one folder per version of its source, so a changed source is rebuilt and the old one is left alone. */
export const helperDir = (/** @type {string} */ source = MIRROR_SOURCE, root = path.join(toolchainRoot, 'mirror')) => path.join(root, createHash('sha256').update(source).digest('hex').slice(0, 16));

/**
 * Compiles the helper once into `dataDir` with the Swift compiler that ships with Xcode (or the command line tools); nothing is installed.
 * @param {{ root?: string, source?: string, compile?: (swiftc: string, args: string[], timeout: number) => Promise<void>, compileMs?: number }} [deps] @returns {Promise<string>} the path of the program
 */
export function ensureHelper({ root, source = MIRROR_SOURCE, compile = defaultCompile, compileMs = COMPILE_MS } = {}) {
  const directory = helperDir(source, root);
  // Two phones shown together ask for the same program: they wait for one compile.
  const pending = compiling.get(directory) ?? compileHelper({ directory, source, compile, compileMs }).finally(() => compiling.delete(directory));
  compiling.set(directory, pending);
  return pending;
}

/** @type {Map<string, Promise<string>>} */
const compiling = new Map();

/** @param {{ directory: string, source: string, compile: (swiftc: string, args: string[], timeout: number) => Promise<void>, compileMs: number }} options */
async function compileHelper({ directory, source, compile, compileMs }) {
  const binary = path.join(directory, 'mr-mirror');
  if (await access(binary).then(() => true, () => false)) return binary;
  const swiftc = await resolveBinary('swiftc', { extraDirs: ['/usr/bin'] }).catch(() => { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'swiftc' }); });
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'mr-mirror.swift');
  await writeFile(file, source, { mode: 0o600 });
  // Another Runner may be compiling the same program: each writes its own file.
  const partial = `${binary}.${process.pid}.partial`;
  try { await compile(swiftc, ['-O', '-swift-version', '5', '-o', partial, file], compileMs); }
  catch (error) { await rm(partial, { force: true }); throw new RunnerError('MIRRORING_HELPER_FAILED', { reason: /** @type {any} */ (error)?.killed ? `o compilador passou de ${Math.round(compileMs / 1000)} s sem terminar (leva uns 5 s); feche o Xcode e o que estiver compilando e tente de novo` : String(/** @type {any} */ (error)?.stderr ?? /** @type {any} */ (error)?.message ?? '').split('\n').find(line => /error:/.test(line))?.replace(/\/[^\s:]+\//g, '').slice(0, 200) || 'o compilador não respondeu' }); }
  await rename(partial, binary);
  return binary;
}

const defaultCompile = (/** @type {string} */ swiftc, /** @type {string[]} */ args, /** @type {number} */ timeout) => new Promise((resolve, reject) => {
  execFile(swiftc, args, { timeout, maxBuffer: 4 << 20 }, error => error ? reject(error) : resolve(undefined));
});

/**
 * Runs one helper command and parses its JSON line. A helper that exits 2 says in its message that the window is not ready; any other failure is a helper failure.
 * @param {string} binary @param {string[]} args @param {{ input?: string, timeoutMs?: number }} [options]
 */
export function runHelper(binary, args, { input, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, args, { timeout: timeoutMs, maxBuffer: 8 << 20 }, (error, stdout, stderr) => {
      if (error) return reject(/not-ready/.test(String(stderr)) ? new RunnerError('MIRRORING_NOT_READY', { reason: 'a janela do iPhone Mirroring sumiu: abra o app iPhone Mirroring e deixe a janela visível' }) : new RunnerError('MIRRORING_HELPER_FAILED', { reason: String(stderr).trim().slice(0, 200) || 'o programa de apoio falhou' }));
      try { resolve(JSON.parse(stdout.trim().split('\n').at(-1) ?? '')); } catch { reject(new RunnerError('MIRRORING_HELPER_FAILED', { reason: 'o programa de apoio respondeu algo ilegível' })); }
    });
    child.stdin?.end(input ?? '');
  });
}
