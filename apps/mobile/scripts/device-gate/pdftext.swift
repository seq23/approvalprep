// THE DEVICE GATE's PDF reader (scripts/device-gate/checks.ts): prints the text of every page of a PDF with Apple's
// PDFKit, so a check can prove the PDF the app made holds the person's own details (the letter's words are in
// compressed content streams, which a byte search cannot read). Usage: pdftext <file.pdf>. Exit 2 = not a PDF.
import Foundation
import PDFKit

guard CommandLine.arguments.count > 1, let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])) else {
  FileHandle.standardError.write("pdftext: not a readable PDF\n".data(using: .utf8)!); exit(2)
}
print("PAGES \(doc.pageCount)")
for i in 0..<doc.pageCount { print(doc.page(at: i)?.string ?? "") }
