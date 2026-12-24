/**
 * Real PDF.js renders (legacy Node build + @napi-rs/canvas) of synthetic PDFs
 * with annotations and a filled form field: the same two renders the browser
 * renderer compares (AnnotationMode.ENABLE vs DISABLE at the export scale).
 *
 * Fixtures:
 *  - fixtures/synthetic/week6/annotated_form.pdf (scripts/fixtures/make_annotation_fixture.mjs)
 *  - fixtures/synthetic/week4/demo_two_pages.pdf (no annotations: control)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import { findAppearanceRegions, type AnnotationBox } from '../../src/modules/inspection/annotationAppearance';
import { ROOT } from '../helpers/fixtures';

const SCALE = 2.5; // DEFAULT_LIMITS.pdfTargetScale for a Letter page

async function analyse(file: string) {
  const data = new Uint8Array(readFileSync(join(ROOT, file)));
  const task = pdfjs.getDocument({
    data,
    verbosity: 0,
    useSystemFonts: false,
    enableXfa: false,
    standardFontDataUrl: join(ROOT, 'node_modules/pdfjs-dist/standard_fonts/'),
  });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: SCALE });
    const w = Math.floor(viewport.width);
    const h = Math.floor(viewport.height);
    const anns = (await page.getAnnotations({ intent: 'display' })) as { subtype: string; rect: number[]; fieldType?: string }[];
    const boxes: AnnotationBox[] = anns
      .filter((a) => a.subtype !== 'Popup')
      .map((a) => {
        const [x0, y0] = viewport.convertToViewportPoint(a.rect[0]!, a.rect[1]!) as number[];
        const [x1, y1] = viewport.convertToViewportPoint(a.rect[2]!, a.rect[3]!) as number[];
        return { kind: a.subtype === 'Widget' ? 'form-field' : 'annotation', subtype: a.subtype, ...(a.fieldType ? { fieldType: a.fieldType } : {}), box: { x0: x0!, y0: y0!, x1: x1!, y1: y1! } };
      });
    const render = async (annotationMode: number) => {
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext('2d');
      await page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport, background: '#ffffff', annotationMode }).promise;
      return new Uint8ClampedArray(ctx.getImageData(0, 0, w, h).data);
    };
    const withA = await render(pdfjs.AnnotationMode.ENABLE);
    const withoutA = await render(pdfjs.AnnotationMode.DISABLE);
    return { displayed: anns.map((a) => a.subtype).sort(), boxes, ...findAppearanceRegions(0, withA, withoutA, w, h, boxes), w, h };
  } finally {
    await task.destroy();
  }
}

describe('visible annotation and form appearances (real PDF.js renders)', () => {
  it('finds the FreeText comment and the filled form field, and nothing for hidden or borderless annotations', async () => {
    const r = await analyse('fixtures/synthetic/week6/annotated_form.pdf');
    // PDF.js lists the Hidden-flag FreeText too; it draws nothing, so the pixel comparison drops it.
    expect(r.displayed).toEqual(['FreeText', 'FreeText', 'FreeText', 'Link', 'Text', 'Widget']);
    const kinds = r.regions.map((x) => `${x.kind}:${x.subtype}`);
    // Node build: only the FreeText WITH an appearance stream is drawn. The one without is drawn
    // in browsers (generated appearance needs OffscreenCanvas); tests/e2e/annotations.spec.ts covers that.
    expect(kinds.filter((k) => k === 'annotation:FreeText')).toHaveLength(1);
    expect(kinds).toContain('form-field:Widget');
    expect(kinds).not.toContain('annotation:Link');
    expect(r.notVisible).toBeGreaterThanOrEqual(3); // hidden FreeText, borderless Link, FreeText without appearance (Node)
    expect(r.regions.some((x) => x.kind === 'unattributed')).toBe(false);
    // The area sits on the annotation rectangle (PDF y 455–490 → top ≈ (792-490)/792).
    const ft = r.regions.find((x) => x.subtype === 'FreeText')!;
    expect(ft.region.y).toBeCloseTo((792 - 490) / 792, 2);
    expect(ft.region.x).toBeCloseTo(160 / 612, 2);
    const field = r.regions.find((x) => x.kind === 'form-field')!;
    expect(field.fieldType).toBe('Tx');
  });

  it('a PDF without annotations yields no areas (control)', async () => {
    const r = await analyse('fixtures/synthetic/week4/demo_two_pages.pdf');
    expect(r.boxes).toEqual([]);
    expect(r.regions).toEqual([]);
  });
});
