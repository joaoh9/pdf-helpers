import type { ConversionMode } from './docx';

export type ConvertRequest = { input: Uint8Array; mode: ConversionMode };
export type ConvertResponse =
  | { kind: 'progress'; page: number; total: number }
  | { kind: 'success'; output: ArrayBuffer; imagePages: number }
  | { kind: 'error'; reason: 'password' | 'failed' };

self.onmessage = async ({ data }: MessageEvent<ConvertRequest>) => {
  // Register the message handler before initializing WebAssembly.
  let converter: typeof import('./docx') | undefined;
  try {
    converter = await import('./docx');
    const result = await converter.convertPdf(data.input, data.mode, (page, total) => {
      self.postMessage({ kind: 'progress', page, total } satisfies ConvertResponse);
    });
    self.postMessage({ kind: 'success', ...result } satisfies ConvertResponse, { transfer: [result.output] });
  } catch (error) {
    self.postMessage({
      kind: 'error', reason: converter && error instanceof converter.PasswordRequired ? 'password' : 'failed',
    } satisfies ConvertResponse);
  }
};
