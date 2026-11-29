// Copied from: keepmyproof scripts/device-gate/ocr.swift @ 50a866b (unchanged but this line; used here for the share sheet, the print sheet and the rating prompt, which are other processes' views).
// THE DEVICE GATE's reader (app-switcher-preview-hidden, scripts/device-gate/checks.ts): prints every line of text
// Apple's Vision framework reads in an image. Usage: ocr <image> [--boxes]. Exit 2 = the image could not be read.
// --boxes: each line is "x y w h<TAB>text", the box as fractions of the image from its top-left corner (the system
// file picker is another process's view, which AXe's tree of the app never shows: gate run 46188281479).
import AppKit
import Vision

guard CommandLine.arguments.count > 1,
      let image = NSImage(contentsOfFile: CommandLine.arguments[1].hasPrefix("--") ? CommandLine.arguments.last! : CommandLine.arguments[1]),
      let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  FileHandle.standardError.write("ocr: cannot read the image\n".data(using: .utf8)!); exit(2)
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
do { try VNImageRequestHandler(cgImage: cg, options: [:]).perform([request]) } catch {
  FileHandle.standardError.write("ocr: \(error)\n".data(using: .utf8)!); exit(2)
}
let boxes = CommandLine.arguments.contains("--boxes")
for observation in request.results ?? [] {
  guard let best = observation.topCandidates(1).first else { continue }
  if boxes {
    let b = observation.boundingBox
    print(String(format: "%.4f %.4f %.4f %.4f\t%@", b.minX, 1 - b.maxY, b.width, b.height, best.string))
  } else { print(best.string) }
}
