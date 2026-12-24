/**
 * Synthetic PDF with annotations and a filled form field (release 0.2.0-rc.2).
 * Deterministic output (fixed dates, no random IDs): node scripts/fixtures/make_annotation_fixture.mjs
 *
 * Page content (drawn in the page content stream):
 *   - header, an e-mail line (detected like any page text), a reference line
 * Annotations:
 *   - FreeText "Call Riley Example at (202) 555-0187" WITH an appearance stream
 *     (drawn by every renderer)
 *   - FreeText "Follow-up: jordan@example.org" WITHOUT an appearance stream
 *     (PDF.js generates one from /DA in browsers, where OffscreenCanvas exists;
 *     the Node build does not draw it)
 *   - AcroForm text field "applicant.name" = "Jordan Sample" (appearance stream)
 *   - Text (sticky note) whose comment text is NOT drawn on the page
 *   - FreeText with the Hidden flag: never displayed
 *   - Link without a border: nothing drawn
 * All values are invented (example.com, 555-01xx).
 */
import { writeFileSync } from 'node:fs';
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';

const out = process.argv[2] ?? 'fixtures/synthetic/week6/annotated_form.pdf';
const fixed = new Date('2026-01-01T00:00:00Z');
const doc = await PDFDocument.create({ updateMetadata: false });
doc.setCreationDate(fixed);
doc.setModificationDate(fixed);
const font = await doc.embedFont(StandardFonts.Helvetica);
const bold = await doc.embedFont(StandardFonts.HelveticaBold);
const page = doc.addPage([612, 792]);
page.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: rgb(0.08, 0.16, 0.27) });
page.drawText('SYNTHETIC TEST DOCUMENT', { x: 40, y: 750, size: 22, font: bold, color: rgb(1, 1, 1) });
page.drawText('Annotations and form fields', { x: 40, y: 726, size: 13, font, color: rgb(0.85, 0.88, 0.95) });
page.drawText('Email:', { x: 40, y: 640, size: 16, font: bold });
page.drawText('alex@example.com', { x: 160, y: 640, size: 16, font });
page.drawText('Applicant name:', { x: 40, y: 560, size: 16, font: bold });
page.drawText('Reviewer note:', { x: 40, y: 470, size: 16, font: bold });
page.drawText('Reference RETAIN-0601 stays readable', { x: 40, y: 300, size: 14, font });

const ctx0 = doc.context;
const apContent = 'q 1 1 0.85 rg 0 0 360 35 re f Q BT /Helv 14 Tf 0 g 6 12 Td (Call Riley Example at \\(202\\) 555-0187) Tj ET';
const ap = ctx0.register(
  ctx0.stream(apContent, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 360, 35], Resources: { Font: { Helv: font.ref } } }),
);

const ctx = doc.context;
const annots = [
  ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [160, 455, 520, 490], F: 4, Contents: PDFString.of('Call Riley Example at (202) 555-0187'), DA: PDFString.of('/Helv 14 Tf 0 g'), AP: { N: ap } }),
  ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [160, 415, 520, 445], F: 4, Contents: PDFString.of('Follow-up: jordan@example.org'), DA: PDFString.of('/Helv 14 Tf 0 g') }),
  ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [540, 640, 560, 660], F: 4, Contents: PDFString.of('NOTE-SEED-0602 comment text not drawn on the page'), Open: false }),
  ctx.obj({ Type: 'Annot', Subtype: 'FreeText', Rect: [160, 360, 520, 390], F: 2, Contents: PDFString.of('HIDDEN-SEED-0603 hidden annotation'), DA: PDFString.of('/Helv 14 Tf 0 g') }),
  ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 290, 330, 316], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://example.com/') } }),
].map((a) => ctx.register(a));
page.node.set(PDFName.of('Annots'), ctx.obj(annots));
const form = doc.getForm();
const tf = form.createTextField('applicant.name');
tf.setText('Jordan Sample');
tf.addToPage(page, { x: 200, y: 550, width: 260, height: 28, font });
writeFileSync(out, await doc.save({ useObjectStreams: false }));
console.log('wrote', out);
