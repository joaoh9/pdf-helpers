import {
  Document, ImageRun, Packer, PageOrientation, Paragraph, TextRun, type ISectionOptions,
} from 'docx';
import * as mupdf from 'mupdf';

export type ConversionMode = 'editable' | 'images';
export class PasswordRequired extends Error {}

const pixels = (points: number) => points * 96 / 72;
const twips = (points: number) => Math.round(points * 20);

// Render only the visible region. This also handles rotated, masked and cropped images.
function picture(page: mupdf.Page, bounds: mupdf.Rect, fit: number, fullPage = false) {
  const [x, y, right, bottom] = bounds;
  const width = right - x;
  const height = bottom - y;
  // Limit the raster size for oversized scans and posters.
  const scale = Math.min(2, 3000 / Math.max(width, height));
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB,
    [0, 0, Math.ceil(width * scale), Math.ceil(height * scale)], false);
  try {
    pixmap.clear(255);
    const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap);
    try {
      page.run(device, [scale, 0, 0, scale, -x * scale, -y * scale]);
      device.close();
    } finally {
      device.destroy();
    }
    const image = new ImageRun({
      type: 'png',
      data: pixmap.asPNG(),
      transformation: { width: pixels(width * fit), height: pixels(height * fit) },
      floating: fullPage ? {
        horizontalPosition: { relative: 'page', offset: 0 },
        verticalPosition: { relative: 'page', offset: 0 },
        behindDocument: true,
      } : undefined,
    });
    return new Paragraph({ children: [image], spacing: { before: 0, after: 0 } });
  } finally {
    pixmap.destroy();
  }
}

type Span = { text: string; size: number; bold: boolean; italics: boolean; font: string };

function editableContent(page: mupdf.Page, bounds: mupdf.Rect, margin: number, pageFit: number) {
  const text = page.toStructuredText('preserve-images,dehyphenate');
  const paragraphs: Paragraph[] = [];
  const [left, top, right, bottom] = bounds;
  const contentWidth = (right - left - margin * 2) * pageFit;
  const contentHeight = (bottom - top - margin * 2) * pageFit;
  try {
    if (!text.asText().trim()) return [];
    let spans: Span[] = [];
    let newLine = false;
    text.walk({
      onChar(char, _origin, font, points) {
        const size = Math.max(12, Math.min(144, Math.round(points * pageFit * 2)));
        const bold = font.isBold();
        const italics = font.isItalic();
        const family = font.isMono() ? 'Courier New' : font.isSerif() ? 'Times New Roman' : 'Arial';
        font.destroy();
        // PDF strings can contain control characters forbidden by XML 1.0.
        if (/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(char)) return;
        let span = spans.at(-1);
        if (newLine && span && !/[-\s]$/u.test(span.text) && !/\s/u.test(char)) span.text += ' ';
        newLine = false;
        if (!span || span.size !== size || span.bold !== bold || span.italics !== italics || span.font !== family) {
          span = { text: '', size, bold, italics, font: family };
          spans.push(span);
        }
        span.text += char;
      },
      endLine() {
        newLine = true;
      },
      endTextBlock() {
        if (spans.some(span => span.text.trim())) {
          paragraphs.push(new Paragraph({
            children: spans.map(span => new TextRun(span)),
            spacing: { after: 100 },
          }));
        }
        spans = [];
        newLine = false;
      },
      onImageBlock([x, y, x2, y2], _transform, image) {
        image.destroy();
        const clip: mupdf.Rect = [Math.max(left, x), Math.max(top, y), Math.min(right, x2), Math.min(bottom, y2)];
        const w = clip[2] - clip[0];
        const h = clip[3] - clip[1];
        if (w < 1 || h < 1) return;
        const fit = Math.min(pageFit, contentWidth / w, Math.max(1, contentHeight - 12) / h);
        paragraphs.push(picture(page, clip, fit));
      },
    });
    return paragraphs;
  } finally {
    text.destroy();
  }
}

export async function convertPdf(input: Uint8Array, mode: ConversionMode,
  onProgress?: (page: number, total: number) => void) {
  const pdf = mupdf.Document.openDocument(input, 'application/pdf');
  const sections: ISectionOptions[] = [];
  let imagePages = 0;
  try {
    if (pdf.needsPassword()) throw new PasswordRequired();
    const count = pdf.countPages();
    if (!pdf.isPDF() || !count) throw new Error('Invalid PDF');
    for (let i = 0; i < count; i++) {
      onProgress?.(i + 1, count);
      const page = pdf.loadPage(i);
      try {
        const bounds = page.getBounds();
        const width = bounds[2] - bounds[0];
        const height = bounds[3] - bounds[1];
        // Word supports pages up to 22 inches. Scale larger source pages to fit.
        const fit = Math.min(1, 22 * 72 / Math.max(width, height));
        const margin = Math.min(48, width / 10, height / 10);
        const children = mode === 'editable' ? editableContent(page, bounds, margin, fit) : [];
        const inset = children.length ? twips(margin * fit) : 0;
        if (!children.length) {
          children.push(picture(page, bounds, fit, true));
          imagePages++;
        }
        sections.push({
          properties: {
            page: {
              size: {
                width: twips(Math.min(width, height) * fit),
                height: twips(Math.max(width, height) * fit),
                orientation: width > height ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
              },
              margin: { left: inset, right: inset, top: inset, bottom: inset },
            },
          },
          children,
        });
      } finally {
        page.destroy();
      }
    }
  } finally {
    pdf.destroy();
  }
  const doc = new Document({ creator: 'PDF Helpers', sections });
  return { output: await Packer.toArrayBuffer(doc), imagePages };
}
