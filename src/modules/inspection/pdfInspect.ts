/**
 * PDF hidden-content inspection through PDF.js document APIs (no rendering, no
 * script execution, no URL access). Each check reports found / not found /
 * failed independently, so one malformed structure never hides the others.
 * Values are summarised (field names, counts), never shown verbatim.
 *
 * The redacted export is rebuilt from page images (exportMaskedPdf), so none of
 * these structures is carried into the output; the export's structure check
 * verifies that independently.
 */
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { DocumentFinding, FindingStatus } from '../detection/types';

const STEP_TIMEOUT_MS = 4000;
const MAX_PAGES_FOR_ANNOTATIONS = 200;

async function step<T>(fn: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      fn(),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error('timeout')), STEP_TIMEOUT_MS);
      }),
    ]);
    return { ok: true, value };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

const finding = (kind: string, label: string, status: FindingStatus, detail?: string, sensitive?: boolean): DocumentFinding => ({
  id: `pdf-${kind}`,
  kind: `pdf-${kind}`,
  label,
  status,
  ...(detail ? { detail } : {}),
  ...(sensitive ? { sensitive } : {}),
});

const INFO_LABEL: Record<string, string> = {
  Title: 'title',
  Author: 'author',
  Subject: 'subject',
  Keywords: 'keywords',
  Creator: 'creating application',
  Producer: 'producer',
  CreationDate: 'creation date',
  ModDate: 'modification date',
};

/** Count incremental-update sections (each saved revision ends with %%EOF). */
export function countRevisions(bytes: Uint8Array): number {
  let n = 0;
  const limit = Math.min(bytes.length, 64 * 1024 * 1024);
  for (let i = 0; i + 4 < limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x25 && bytes[i + 2] === 0x45 && bytes[i + 3] === 0x4f && bytes[i + 4] === 0x46) n++;
  }
  return n;
}

export async function inspectPdf(doc: PDFDocumentProxy, bytes: Uint8Array): Promise<DocumentFinding[]> {
  const out: DocumentFinding[] = [];

  const meta = await step(() => doc.getMetadata());
  if (!meta.ok) out.push(finding('metadata', 'Document properties', 'failed'));
  else {
    const info = (meta.value.info ?? {}) as Record<string, unknown>;
    const present = Object.keys(INFO_LABEL).filter((k) => typeof info[k] === 'string' && (info[k] as string).trim() !== '');
    const custom = info.Custom && typeof info.Custom === 'object' ? Object.keys(info.Custom as object).length : 0;
    out.push(
      present.length || custom
        ? finding(
            'metadata',
            'Document properties',
            'found',
            `Contains ${[...present.map((k) => INFO_LABEL[k]!), ...(custom ? [`${custom} custom field${custom > 1 ? 's' : ''}`] : [])].join(', ')}.`,
            present.includes('Author') || present.includes('Title') || present.includes('Subject') || present.includes('Keywords') || custom > 0,
          )
        : finding('metadata', 'Document properties', 'not-found'),
    );
    out.push(meta.value.metadata ? finding('xmp', 'XMP metadata', 'found', 'May include author, tools, edit history or identifiers.', true) : finding('xmp', 'XMP metadata', 'not-found'));
  }

  const att = await step(() => doc.getAttachments());
  if (!att.ok) out.push(finding('attachments', 'Attached files', 'failed'));
  else {
    const n = att.value ? Object.keys(att.value as object).length : 0;
    out.push(n ? finding('attachments', 'Attached files', 'found', `${n} embedded file${n > 1 ? 's' : ''}. Their contents were not opened.`, true) : finding('attachments', 'Attached files', 'not-found'));
  }

  const js = await step(async () => {
    const actions = await doc.getJSActions();
    return actions ? Object.keys(actions as object).length : 0;
  });
  if (!js.ok) out.push(finding('javascript', 'Scripts', 'failed'));
  else out.push(js.value ? finding('javascript', 'Scripts', 'found', 'The PDF contains JavaScript actions. They were not run.') : finding('javascript', 'Scripts', 'not-found'));

  const fields = await step(() => doc.getFieldObjects());
  if (!fields.ok) out.push(finding('forms', 'Form fields', 'failed'));
  else {
    const v = fields.value as unknown;
    const groups: unknown[] = v instanceof Map ? [...v.values()] : v && typeof v === 'object' ? Object.values(v) : [];
    const all = groups.flat() as { type?: string; value?: unknown }[];
    const filled = all.filter((f) => f.type !== 'signature' && f.value !== undefined && f.value !== null && String(f.value).trim() !== '' && f.value !== 'Off').length;
    const sigs = all.filter((f) => f.type === 'signature').length;
    out.push(
      all.length
        ? finding('forms', 'Form fields', 'found', `${all.length} field${all.length > 1 ? 's' : ''}, ${filled} filled in. Values drawn on the page are scanned like other text and stay visible in the export unless redacted.`, filled > 0)
        : finding('forms', 'Form fields', 'not-found'),
    );
    out.push(sigs ? finding('signatures', 'Digital signatures', 'found', `${sigs} signature field${sigs > 1 ? 's' : ''}. Signer certificates can contain names.`, true) : finding('signatures', 'Digital signatures', 'not-found'));
  }

  const layers = await step(async () => {
    const cfg = await doc.getOptionalContentConfig();
    let n = 0;
    let hidden = 0;
    for (const [, group] of cfg) {
      n++;
      if (!(group as { visible?: boolean }).visible) hidden++;
    }
    return { n, hidden };
  });
  if (!layers.ok) out.push(finding('layers', 'Layers', 'failed'));
  else
    out.push(
      layers.value.n
        ? finding('layers', 'Layers', 'found', `${layers.value.n} layer${layers.value.n > 1 ? 's' : ''}${layers.value.hidden ? `, ${layers.value.hidden} hidden by default` : ''}. Hidden layers are not shown or scanned.`, layers.value.hidden > 0)
        : finding('layers', 'Layers', 'not-found'),
    );

  const ann = await step(async () => {
    const counts = new Map<string, number>();
    const pages = Math.min(doc.numPages, MAX_PAGES_FOR_ANNOTATIONS);
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      try {
        for (const a of (await page.getAnnotations({ intent: 'display' })) as { subtype?: string }[]) {
          const t = a.subtype ?? 'Other';
          if (t === 'Widget') continue; // form fields are reported above
          counts.set(t, (counts.get(t) ?? 0) + 1);
        }
      } finally {
        page.cleanup();
      }
    }
    return { counts, complete: pages === doc.numPages };
  });
  if (!ann.ok) out.push(finding('annotations', 'Comments and annotations', 'failed'));
  else {
    const c = ann.value.counts;
    const total = [...c.values()].reduce((a, b) => a + b, 0);
    const links = c.get('Link') ?? 0;
    const notes = total - links;
    out.push(
      notes
        ? finding('annotations', 'Comments and annotations', 'found', `${notes} annotation${notes > 1 ? 's' : ''} (${[...c.entries()].filter(([k]) => k !== 'Link').map(([k, v]) => `${v} ${k}`).join(', ')}). Comment text that is not drawn on the page is not exported; anything drawn on the page is listed under Annotations & form fields.`, true)
        : finding('annotations', 'Comments and annotations', ann.value.complete ? 'not-found' : 'not-inspected'),
    );
    out.push(links ? finding('links', 'Links', 'found', `${links} link${links > 1 ? 's' : ''}. Link targets were not opened.`) : finding('links', 'Links', 'not-found'));
  }

  const outline = await step(() => doc.getOutline());
  if (!outline.ok) out.push(finding('outline', 'Bookmarks', 'failed'));
  else out.push(outline.value?.length ? finding('outline', 'Bookmarks', 'found', `${outline.value.length} top-level bookmark${outline.value.length > 1 ? 's' : ''}.`) : finding('outline', 'Bookmarks', 'not-found'));

  const revisions = countRevisions(bytes);
  out.push(
    revisions > 1
      ? finding('revisions', 'Earlier revisions', 'found', `The file was saved ${revisions} times. Earlier versions of edited content may still be inside the original file.`, true)
      : finding('revisions', 'Earlier revisions', revisions === 1 ? 'not-found' : 'not-inspected'),
  );
  return out;
}
