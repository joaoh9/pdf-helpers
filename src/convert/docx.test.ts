import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as mupdf from 'mupdf';
import { describe, expect, it, vi } from 'vitest';
import { convertPdf, PasswordRequired } from './docx';

async function fixture() {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([612, 792]);
  first.drawText('Résumé <Q&A>', {
    x: 40, y: 740, size: 18, font: await pdf.embedFont(StandardFonts.HelveticaBold),
  });
  first.drawText('A wrapped paragraph\ncontinues here.', { x: 40, y: 700, size: 12, lineHeight: 14 });
  const image = await pdf.embedPng(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ZkAAAAASUVORK5CYII=', 'base64'));
  first.drawImage(image, { x: 40, y: 600, width: 25, height: 25 });
  pdf.addPage([792, 612]).drawRectangle({ x: 20, y: 40, width: 160, height: 90, color: rgb(0, 0.5, 1) });
  pdf.addPage().drawText('Last page', { x: 40, y: 700 });
  return pdf.save();
}

describe('convertPdf', () => {
  it('preserves editable text, formatting, images and pages without text', async () => {
    const progress = vi.fn();
    const { output, imagePages } = await convertPdf(await fixture(), 'editable', progress);
    const zip = unzipSync(new Uint8Array(output));
    const xml = strFromU8(zip['word/document.xml']);
    expect(strFromU8(zip['[Content_Types].xml'])).toContain('wordprocessingml.document.main+xml');
    expect(xml).toContain('Résumé &lt;Q&amp;A&gt;');
    expect(xml).toContain('<w:b/>');
    expect(xml).toContain('w:val="36"');
    expect(xml).toContain('A wrapped paragraph continues here.');
    expect(xml).toMatch(/Résumé.*landscape.*Last page/s);
    expect(xml.match(/<w:sectPr>/g)).toHaveLength(3);
    expect(xml.match(/<w:drawing>/g)).toHaveLength(2);
    expect(Object.keys(zip).filter(name => name.endsWith('.png'))).toHaveLength(2);
    expect(imagePages).toBe(1);
    expect(progress.mock.calls).toEqual([[1, 3], [2, 3], [3, 3]]);
  });

  it('renders every page as an image in layout mode', async () => {
    const { output, imagePages } = await convertPdf(await fixture(), 'images');
    const xml = strFromU8(unzipSync(new Uint8Array(output))['word/document.xml']);
    expect(imagePages).toBe(3);
    expect(xml).not.toContain('Résumé');
    expect(xml.match(/<wp:anchor /g)).toHaveLength(3);
    expect(xml).toContain('w:w="15840" w:h="12240"');
  });

  it('reports password protection separately from corrupt files', async () => {
    const pdf = new mupdf.PDFDocument(await fixture());
    const locked = pdf.saveToBuffer('encrypt=aes-256,user-password=secret,owner-password=owner');
    await expect(convertPdf(locked.asUint8Array(), 'editable')).rejects.toBeInstanceOf(PasswordRequired);
    locked.destroy();
    pdf.destroy();
    await expect(convertPdf(new Uint8Array(), 'editable')).rejects.toThrow();
  });
});
