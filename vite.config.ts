import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [viteSingleFile(), {
    name: 'offline-policy',
    apply: 'build',
    transformIndexHtml(html) {
      const policy = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; worker-src blob: data:; connect-src data: blob:; img-src data:; font-src data:";
      return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  }],
  worker: {
    // file:// pages need classic blob workers. Bundle MuPDF's top-level await
    // as ES first, then wrap the single chunk for the classic worker.
    format: 'iife',
    plugins: () => [{
      name: 'offline-worker',
      apply: 'build',
      outputOptions(options) {
        return { ...options, format: 'es', codeSplitting: false };
      },
      renderChunk(code) {
        return `(async () => { ${code.replaceAll('import.meta.url', 'self.location.href')} })();`;
      },
    }],
  },
  optimizeDeps: { include: ['@jspawn/ghostscript-wasm/gs.js'], exclude: ['mupdf'] },
});
