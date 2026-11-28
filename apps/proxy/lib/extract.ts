import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

export async function extractText(buf: Buffer, mediaType: string): Promise<string> {
  if (mediaType === "application/pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      const res = await parser.getText();
      return res.text;
    } finally {
      await parser.destroy();
    }
  }
  if (mediaType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const res = await mammoth.extractRawText({ buffer: buf });
    return res.value;
  }
  return buf.toString("utf8");
}
