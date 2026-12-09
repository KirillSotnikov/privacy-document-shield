/// <reference lib="webworker" />
/**
 * Barcode/QR worker: decodes symbols in a page raster with zxing-cpp
 * (WebAssembly, served from this origin — the package's default CDN location
 * is overridden). Returns symbol format, position and a content category only;
 * the decoded text never leaves the worker.
 */
import { prepareZXingModule, readBarcodes, type ReadResult } from 'zxing-wasm/reader';
import { classifyBarcodeText } from './barcodeContent';

export interface BarcodeRequest {
  id: number;
  image: ImageData;
  wasmUrl: string;
}

export interface BarcodeSymbol {
  format: string;
  /** Quadrilateral corners in image pixels. */
  points: { x: number; y: number }[];
  kind: string;
  secret: boolean;
  personal: boolean;
}

export type BarcodeResponse = { id: number; ok: true; symbols: BarcodeSymbol[] } | { id: number; ok: false };

let ready: Promise<unknown> | null = null;

self.onmessage = async (e: MessageEvent<BarcodeRequest>) => {
  const { id, image, wasmUrl } = e.data;
  try {
    ready ??= prepareZXingModule({
      overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
      fireImmediately: true,
    });
    await ready;
    const results: ReadResult[] = await readBarcodes(image, { tryHarder: true, maxNumberOfSymbols: 32, returnErrors: false });
    const symbols: BarcodeSymbol[] = results
      .filter((r) => r.isValid)
      .slice(0, 32)
      .map((r) => {
        const p = r.position;
        const c = classifyBarcodeText(r.text);
        return { format: r.format, points: [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map((q) => ({ x: q.x, y: q.y })), ...c };
      });
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, ok: true, symbols } satisfies BarcodeResponse);
  } catch {
    (self as unknown as DedicatedWorkerGlobalScope).postMessage({ id, ok: false } satisfies BarcodeResponse);
  }
};
