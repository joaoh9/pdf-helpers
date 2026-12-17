import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';

const pdf = await PDFDocument.create();
pdf.addPage().drawText('Offline conversion', { x: 50, y: 700 });
pdf.addPage().drawRectangle({ x: 100, y: 100, width: 150, height: 150 });

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE_PATH });
try {
  const context = await browser.newContext({ offline: true, locale: 'en-US' });
  const requests = [];
  context.on('request', request => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(new URL('../dist/index.html', import.meta.url).href);
  await page.locator('#file-input').setInputFiles({
    name: 'Example.PDF',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });

  async function run(filename) {
    await page.locator('#run-button').click();
    await page.locator('#download:visible, #status[data-kind="error"]:visible').waitFor();
    assert.ok(await page.locator('#download').isVisible(), await page.locator('#status').textContent());
    const pending = page.waitForEvent('download');
    await page.locator('#download').click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), filename);
    return readFile(await download.path());
  }

  for (const mode of ['editable', 'images']) {
    await page.locator(`input[value="${mode}"]`).check();
    const docx = unzipSync(await run('Example.docx'));
    const xml = strFromU8(docx['word/document.xml']);
    assert.equal(xml.includes('Offline conversion'), mode === 'editable');
    assert.equal(xml.match(/<w:drawing>/g)?.length, mode === 'editable' ? 1 : 2);
  }
  await page.locator('#compress-link').click();
  const compressed = await PDFDocument.load(await run('Example-compressed.pdf'));
  assert.equal(compressed.getPageCount(), 2);
  assert.deepEqual(requests, []);
} finally {
  await browser.close();
}
