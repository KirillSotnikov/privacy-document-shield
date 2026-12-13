/**
 * Main-thread side of local QR/barcode detection. One lazily created module
 * worker per session; each request has a timeout; `dispose()` terminates the
 * worker. Failures never block the scan — they become a "not inspected" note.
 */
import type { RenderedPage } from '../../types/contracts';
import type { EntityType } from '../detection/catalog';
import type { AnalyzedCandidate } from '../detection/engine/engine';
import { CANDIDATE_PADDING_PX } from '../detection/engine/engine';
import type { BarcodeResponse, BarcodeSymbol } from './barcode.worker';

const TIMEOUT_MS = 20_000;
/** Downscale very large rasters before decoding (symbols stay readable; memory stays bounded). */
const MAX_DECODE_PIXELS = 6_000_000;

export function wasmUrl(base = document.baseURI): string {
  return new URL('vendor/zxing/zxing_reader.wasm', base).href;
}

const FORMAT_ENTITY: Record<string, EntityType> = {
  QRCode: 'QR_CODE',
  MicroQRCode: 'QR_CODE',
  rMQRCode: 'QR_CODE',
  PDF417: 'PDF417_BARCODE',
  CompactPDF417: 'PDF417_BARCODE',
  DataMatrix: 'DATA_MATRIX',
};
const LINEAR = /^(Codabar|Code39|Code93|Code128|DataBar|DataBarExpanded|DataBarLimited|DXFilmEdge|EAN8|EAN13|ITF|UPCA|UPCE|ISBN|Linear)/;

export function symbolsToCandidates(symbols: readonly BarcodeSymbol[], pageIndex: number, widthPx: number, heightPx: number, scale = 1): AnalyzedCandidate[] {
  return symbols.map((s, i) => {
    const xs = s.points.map((p) => p.x / scale);
    const ys = s.points.map((p) => p.y / scale);
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const linear = LINEAR.test(s.format);
    if (linear && y1 - y0 < (x1 - x0) * 0.3) {
      // 1D detectors report the scanned rows; extend to a plausible bar height.
      const cy = (y0 + y1) / 2;
      const h = (x1 - x0) * 0.3;
      y0 = cy - h / 2;
      y1 = cy + h / 2;
    }
    // Cover the quiet zone and finder patterns generously (redaction errs on the side of covering more).
    const pad = Math.max(CANDIDATE_PADDING_PX, Math.round(Math.max(x1 - x0, y1 - y0) * 0.06));
    x0 = Math.max(0, Math.floor(x0 - pad));
    y0 = Math.max(0, Math.floor(y0 - pad));
    x1 = Math.min(widthPx, Math.ceil(x1 + pad));
    y1 = Math.min(heightPx, Math.ceil(y1 + pad));
    const region = { x: x0 / widthPx, y: y0 / heightPx, w: (x1 - x0) / widthPx, h: (y1 - y0) / heightPx };
    const entityType = FORMAT_ENTITY[s.format] ?? 'BARCODE';
    const name = entityType === 'QR_CODE' ? 'QR code' : entityType === 'PDF417_BARCODE' ? 'PDF417 barcode' : entityType === 'DATA_MATRIX' ? 'Data Matrix code' : 'Barcode';
    return {
      id: `visual-p${pageIndex}-${entityType}-${i}-${x0}-${y0}`,
      pageIndex,
      entityType,
      category: 'visual',
      label: name,
      region,
      regions: [region],
      pixelBox: { x0, y0, x1, y1 },
      spanIds: [],
      text: `${name} · ${s.kind}`,
      minOcrConfidence: 100,
      recognizerId: 'visual.zxing',
      recognizerVersion: '1.0.0',
      methods: ['barcode'],
      confidence: 'high',
      score: 0.95,
      geometry: linear ? 'approximate' : 'reliable',
      evidence: [
        { kind: 'barcode', label: `Decoded ${s.format} symbol (contains ${s.kind}); contents not opened` },
        ...(linear ? [{ kind: 'geometry' as const, label: 'Bar height estimated — check that the box covers the whole barcode' }] : []),
      ],
      secret: s.secret,
      defaultSelected: true,
      ambiguousWithoutContext: false,
    } satisfies AnalyzedCandidate;
  });
}

export class BarcodeScanner {
  private worker: Worker | null = null;
  private seq = 0;
  private disposed = false;

  private ensure(): Worker {
    this.worker ??= new Worker(new URL('./barcode.worker.ts', import.meta.url), { type: 'module', name: 'pds-barcode' });
    return this.worker;
  }

  /** Decode symbols on a full-resolution page raster. Rejects on failure/timeout. */
  async scan(page: RenderedPage): Promise<AnalyzedCandidate[]> {
    if (this.disposed) throw new Error('disposed');
    const { canvas, widthPx, heightPx, pageIndex } = page;
    const scale = Math.min(1, Math.sqrt(MAX_DECODE_PIXELS / (widthPx * heightPx)));
    let image: ImageData;
    if (scale < 1) {
      const c = document.createElement('canvas');
      c.width = Math.round(widthPx * scale);
      c.height = Math.round(heightPx * scale);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(canvas, 0, 0, c.width, c.height);
      image = ctx.getImageData(0, 0, c.width, c.height);
      c.width = 0;
      c.height = 0;
    } else {
      image = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, widthPx, heightPx);
    }
    const worker = this.ensure();
    const id = ++this.seq;
    const symbols = await new Promise<BarcodeSymbol[]>((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        // A stuck decode must not block later pages: restart the worker.
        this.worker?.terminate();
        this.worker = null;
        reject(new Error('timeout'));
      }, TIMEOUT_MS);
      const onMessage = (e: MessageEvent<BarcodeResponse>) => {
        if (e.data.id !== id) return;
        cleanup();
        if (e.data.ok) resolve(e.data.symbols);
        else reject(new Error('decode-failed'));
      };
      const onError = () => {
        cleanup();
        reject(new Error('worker-failed'));
      };
      const cleanup = () => {
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
      };
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({ id, image, wasmUrl: wasmUrl() }, [image.data.buffer]);
    });
    return symbolsToCandidates(symbols, pageIndex, widthPx, heightPx, scale);
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
  }
}
