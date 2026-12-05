// Lossless PDF compression. Images, text and fonts decode to exactly the same bytes afterwards; they are only
// packed tighter, so the saving is often small and sometimes nothing.
import { deflate, inflate } from "pako";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

const FLATE = PDFName.of("FlateDecode");
const FILTER = PDFName.of("Filter");

/** Returns a smaller copy of the PDF, or the original when that is not safely possible. */
export async function compressPdf(original: Uint8Array): Promise<Uint8Array> {
  try {
    // Invalid objects must throw: by default they are dropped, which would lose content.
    const options = { updateMetadata: false, throwOnInvalidObject: true };
    const pdf = await PDFDocument.load(original, options);
    const objects = pdf.context.enumerateIndirectObjects();

    // Rewriting a digitally signed file would break its signature.
    if (objects.some(([, object]) => object instanceof PDFDict && object.has(PDFName.of("ByteRange")))) {
      return original;
    }

    for (const [ref, object] of objects) {
      if (!(object instanceof PDFRawStream)) continue;
      // Only plain zlib streams are repacked; JPEG and other image formats stay untouched.
      if (object.dict.get(FILTER) !== FLATE) continue;
      try {
        const decoded = inflate(object.contents);
        if (!decoded) continue;
        const packed = deflate(decoded, { level: 9 });
        if (packed.length < object.contents.length) {
          pdf.context.assign(ref, PDFRawStream.of(object.dict, packed));
        }
      } catch {
        // A stream that cannot be decoded is kept as it is.
      }
      // Lets the page repaint between large streams.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const result = await pdf.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
    if (result.length >= original.length) return original;

    const check = await PDFDocument.load(result, options);
    return check.getPageCount() === pdf.getPageCount() ? result : original;
  } catch {
    // Password-protected or damaged files are uploaded unchanged.
    return original;
  }
}
