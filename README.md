# PDF Helpers

Convert or compress PDFs in your browser. Both tools run locally and keep your documents on your device.

## Use offline

Open the built `dist/index.html` directly in a modern browser. You can copy or rename that single file. It includes the WebAssembly engines, Word exporter, fonts and interface. No server, installation or network connection is needed, even on first use. The hosted build also has a **Save for offline use** link.

1. Choose **PDF to DOCX** and drop a PDF onto the page or use **Choose PDF**.
2. Select a conversion mode and click **Convert to DOCX**.
3. Click **Download DOCX** to save the Word document.

**Editable text** uses MuPDF to extract text, basic font styling and embedded images. The exporter rebuilds paragraphs and starts each source page in a new Word section. Text can reflow, and tables, columns and vector graphics may look different. Pages without selectable text are saved as images. There is no OCR.

**Page images** renders each page as a single picture in Word. This preserves the appearance of scans, graphics and complex layouts. Text in these pictures cannot be edited.

Use an unlocked copy of a password-protected PDF. Large documents, especially scans, need enough free memory for the PDF and the generated images.

## Compress PDF

Ghostscript shrinks PDFs by downsampling and recompressing their images. Choose Smallest (72 dpi), Balanced (150 dpi) or High quality (300 dpi). If compression increases the file size, you get the original back.

## Development

Use Node.js 22. Dependencies and the test browser need to be available at build and test time only.

```sh
npm ci
npm run dev
npm test
npm run typecheck
npm run build
```

Run the browser test with `npx playwright install chromium` followed by `npm run test:offline`. Alternatively set `CHROMIUM_EXECUTABLE_PATH` to an installed Chromium executable. The test builds the app, opens it from disk in a fresh offline browser context, inspects both DOCX outputs, checks compression and fails on HTTP requests.

The interface supports English, Brazilian Portuguese and Spanish. Translations live in `src/i18n/locales/`. The browser language selects the initial locale, and the header lets you change it.

Pushes to `main` deploy the build to [GitHub Pages](https://joaoh9.github.io/pdf-helpers/) via `.github/workflows/deploy.yml`.

## License

AGPL-3.0. The app bundles [MuPDF](https://mupdf.com/), [docx](https://github.com/dolanmiu/docx), [Ghostscript WebAssembly](https://github.com/jsscheller/ghostscript-wasm) and [DM Sans](https://fontsource.org/fonts/dm-sans).
