import createGhostscript from '@jspawn/ghostscript-wasm/gs.js';
import wasmUrl from '@jspawn/ghostscript-wasm/gs.wasm?url';
import { compressPdf, type GhostscriptFactory, type Preset } from './ghostscript';

export type CompressRequest = { input: Uint8Array; preset: Preset };
export type CompressResponse =
  | { ok: true; output: Uint8Array; inputSize: number; outputSize: number; usedOriginal: boolean }
  | { ok: false; error: string };

function loadWasm() {
  if (!wasmUrl.startsWith('data:')) return WebAssembly.compileStreaming(fetch(wasmUrl));
  // Streaming a large data URL can stall Firefox. Decode the bundled bytes directly.
  const binary = atob(wasmUrl.slice(wasmUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return WebAssembly.compile(bytes);
}

const createModule: GhostscriptFactory = async (options) => {
  const wasm = await loadWasm();
  return createGhostscript({
    ...options,
    instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => {
      WebAssembly.instantiate(wasm, imports).then(done);
      return {};
    },
  }) as ReturnType<GhostscriptFactory>;
};

self.onmessage = async ({ data }: MessageEvent<CompressRequest>) => {
  try {
    const result = await compressPdf({ ...data, createModule });
    const response: CompressResponse = { ok: true, ...result };
    self.postMessage(response, { transfer: [result.output.buffer] });
  } catch (error) {
    const response: CompressResponse = { ok: false, error: error instanceof Error ? error.message : String(error) };
    self.postMessage(response);
  }
};
