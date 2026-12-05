import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Candidate, RenderedPage } from './types/contracts';
import { DEFAULT_LIMITS } from './modules/intake/limits';
import { toSafeError } from './modules/intake/errors';
import { checkAggregateBudget, loadDocument, type LoadedDocument } from './modules/session/documentLoader';
import { createGenerationGuard } from './modules/session/generation';
import { releaseCanvas } from './modules/renderer/image';
import { OcrCancelledError, OcrEngine } from './modules/ocr/ocrEngine';
import { detectCandidates } from './modules/detection/detect';
import { exportGate, initialReviewState, reviewReducer, type ReviewAction } from './modules/review/review';
import { ExportCancelledError, exportMaskedPdf } from './modules/exporter/exportMaskedPdf';
import { FilePicker } from './components/FilePicker';
import { DocumentPreview } from './components/DocumentPreview';
import { OcrPanel, type PageOcrState } from './components/OcrPanel';
import { CandidateList } from './components/CandidateList';
import { ReviewPanel } from './components/ReviewPanel';
import { ExportPanel, type ExportState } from './components/ExportPanel';
import { KIND_LABEL, formatBytes } from './components/labels';

interface DocMeta {
  kind: LoadedDocument['kind'];
  pageCount: number;
  fileSizeBytes: number;
}

type Phase = 'empty' | 'loading' | 'ready' | 'error';

interface ViewState {
  phase: Phase;
  errorMessage: string | null;
  doc: DocMeta | null;
  page: RenderedPage | null;
  pageLoading: boolean;
  /** OCR/detection state per zero-based page index. */
  ocr: Record<number, PageOcrState>;
}

const EMPTY: ViewState = { phase: 'empty', errorMessage: null, doc: null, page: null, pageLoading: false, ocr: {} };
const limits = DEFAULT_LIMITS;

export default function App() {
  const guard = useRef(createGenerationGuard());
  const engineRef = useRef<OcrEngine | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const docRef = useRef<LoadedDocument | null>(null);
  const pageRef = useRef<RenderedPage | null>(null);
  const [view, setView] = useState<ViewState>(EMPTY);
  const [review, dispatchReviewRaw] = useReducer(reviewReducer, initialReviewState);
  const [exportState, setExportState] = useState<ExportState>({ status: 'idle' });
  const exportTokenRef = useRef(0);
  const exportUrlRef = useRef<string | null>(null);
  const [selectedMaskId, setSelectedMaskId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [inputKey, setInputKey] = useState(0);

  /** Invalidate any running export and revoke a finished export's download URL. */
  const clearExport = useCallback(() => {
    exportTokenRef.current++;
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    exportUrlRef.current = null;
    setExportState({ status: 'idle' });
  }, []);

  /** Every review change invalidates an existing export (it no longer matches the approved masks). */
  const dispatchReview = useCallback(
    (action: ReviewAction) => {
      if (action.type !== 'approve') clearExport();
      dispatchReviewRaw(action);
    },
    [clearExport],
  );

  /** Synchronously detach and release everything owned by the current session. */
  const teardown = useCallback(() => {
    clearExport();
    abortRef.current?.abort();
    abortRef.current = null;
    const engine = engineRef.current;
    engineRef.current = null;
    void engine?.terminate();
    releaseCanvas(pageRef.current?.canvas);
    pageRef.current = null;
    const doc = docRef.current;
    docRef.current = null;
    void doc?.dispose();
  }, [clearExport]);

  useEffect(() => teardown, [teardown]);

  const resetSession = useCallback(
    (message: string) => {
      guard.current.next();
      teardown();
      dispatchReview({ type: 'reset' });
      setSelectedMaskId(null);
      setView(EMPTY);
      setInputKey((k) => k + 1); // clears the file input's selection
      setAnnouncement(message);
    },
    [teardown, dispatchReview],
  );

  const handleFile = useCallback(
    async (file: File) => {
      const gen = guard.current.next();
      teardown();
      dispatchReview({ type: 'reset' });
      setSelectedMaskId(null);
      setView({ ...EMPTY, phase: 'loading' });
      setAnnouncement('Checking and decoding the document…');
      let doc: LoadedDocument | null = null;
      try {
        doc = await loadDocument(file, limits);
        if (!guard.current.isCurrent(gen)) return void doc.dispose();
        const page = await doc.getPage(0);
        if (!guard.current.isCurrent(gen)) {
          releaseCanvas(page.canvas);
          return void doc.dispose();
        }
        docRef.current = doc;
        pageRef.current = page;
        setView({
          ...EMPTY,
          phase: 'ready',
          doc: { kind: doc.kind, pageCount: doc.pageCount, fileSizeBytes: doc.fileSizeBytes },
          page,
        });
        setAnnouncement(`Document loaded: ${KIND_LABEL[doc.kind]}, ${doc.pageCount} page(s).`);
      } catch (err) {
        if (doc && docRef.current !== doc) void doc.dispose();
        if (!guard.current.isCurrent(gen)) return;
        const safe = toSafeError(err, 'read-failed');
        setView({ ...EMPTY, phase: 'error', errorMessage: safe.message });
        setAnnouncement(safe.message);
        setInputKey((k) => k + 1);
      }
    },
    [teardown, dispatchReview],
  );

  const setPageOcr = (pageIndex: number, s: PageOcrState) =>
    setView((v) => ({ ...v, ocr: { ...v.ocr, [pageIndex]: s } }));

  const runOcr = useCallback(async () => {
    const page = pageRef.current;
    if (!page || abortRef.current) return;
    const gen = guard.current.current();
    const ac = new AbortController();
    abortRef.current = ac;
    const engine = (engineRef.current ??= new OcrEngine());
    const pageIndex = page.pageIndex;
    const live = () => guard.current.isCurrent(gen) && !ac.signal.aborted;
    setPageOcr(pageIndex, { status: 'running', stage: '', progress: 0 });
    setAnnouncement('Text recognition started.');
    try {
      const result = await engine.run(page.canvas, pageIndex, {
        signal: ac.signal,
        timeoutMs: limits.ocrTimeoutMs,
        onProgress: (p) => {
          if (live()) setPageOcr(pageIndex, { status: 'running', stage: p.status, progress: p.progress });
        },
      });
      if (!live()) return;
      const candidates = detectCandidates(result);
      // Keep only the summary and candidates; the full word list (raw text) is dropped here.
      setPageOcr(pageIndex, {
        status: 'done',
        candidates,
        summary: {
          wordCount: result.words.length,
          lineCount: result.lines.length,
          meanConfidence: result.meanConfidence,
          durationMs: result.durationMs,
        },
      });
      setAnnouncement(`Recognition complete: ${candidates.length} candidate(s) on page ${pageIndex + 1}.`);
    } catch (err) {
      if (!guard.current.isCurrent(gen)) return;
      if (err instanceof OcrCancelledError) {
        setPageOcr(pageIndex, { status: 'cancelled' });
        setAnnouncement('Text recognition cancelled.');
      } else {
        const safe = toSafeError(err, 'ocr-failed');
        setPageOcr(pageIndex, { status: 'error', message: safe.message });
        setAnnouncement(safe.message);
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
    }
  }, []);

  const cancelOcr = useCallback(() => {
    const ac = abortRef.current;
    if (!ac) return;
    const pageIndex = pageRef.current?.pageIndex ?? 0;
    // Invalidate the run: any late callback from it is ignored.
    guard.current.next();
    abortRef.current = null;
    ac.abort();
    engineRef.current = null; // engine.run() terminates the worker on abort
    setPageOcr(pageIndex, { status: 'cancelled' });
    setAnnouncement('Text recognition cancelled.');
  }, []);

  const goToPage = useCallback(async (pageIndex: number) => {
    const doc = docRef.current;
    if (!doc || abortRef.current || pageIndex < 0 || pageIndex >= doc.pageCount) return;
    const gen = guard.current.next();
    setSelectedMaskId(null);
    setView((v) => ({ ...v, pageLoading: true }));
    try {
      const page = await doc.getPage(pageIndex);
      if (!guard.current.isCurrent(gen)) return releaseCanvas(page.canvas);
      const prev = pageRef.current;
      checkAggregateBudget(prev ? [prev] : [], page, limits);
      pageRef.current = page;
      setView((v) => ({ ...v, page, pageLoading: false }));
      if (prev && prev.canvas !== page.canvas) releaseCanvas(prev.canvas);
      setAnnouncement(`Showing page ${pageIndex + 1} of ${doc.pageCount}.`);
    } catch (err) {
      if (!guard.current.isCurrent(gen)) return;
      const safe = toSafeError(err, 'render-failed');
      setView((v) => ({ ...v, pageLoading: false }));
      setAnnouncement(safe.message);
    }
  }, []);

  const handleExport = useCallback(async () => {
    const doc = docRef.current;
    if (!doc) return;
    const gen = guard.current.current();
    const token = ++exportTokenRef.current;
    const live = () => guard.current.isCurrent(gen) && exportTokenRef.current === token;
    setExportState({ status: 'running', stage: 'Starting export' });
    setAnnouncement('Export started.');
    try {
      const result = await exportMaskedPdf(doc, review.masks, {
        limits,
        displayedCanvas: pageRef.current?.canvas ?? null,
        onStage: (stage) => {
          if (live()) setExportState({ status: 'running', stage });
        },
        isCancelled: () => !live(),
      });
      if (!live()) return;
      if (result.passed) {
        const url = URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: 'application/pdf' }));
        exportUrlRef.current = url;
        setExportState({
          status: 'passed',
          url,
          size: result.bytes.length,
          pageCount: result.pageCount,
          maskCount: result.maskCount,
          checks: result.checks,
        });
        setAnnouncement('Export ready: all output checks passed.');
      } else {
        setExportState({ status: 'failed', checks: result.checks });
        setAnnouncement('Export blocked: an output check failed.');
      }
    } catch (err) {
      if (!live() || err instanceof ExportCancelledError) return;
      const safe = toSafeError(err, 'render-failed');
      setExportState({ status: 'error', message: `Export failed. ${safe.message}` });
      setAnnouncement('Export failed.');
    }
  }, [review.masks]);

  const page = view.page;
  const pageIndex = page?.pageIndex ?? 0;
  const pageOcr: PageOcrState = view.ocr[pageIndex] ?? { status: 'idle' };
  const ocrRunning = pageOcr.status === 'running';
  const exporting = exportState.status === 'running';
  const allCandidates: Candidate[] = Object.values(view.ocr).flatMap((s) => (s.status === 'done' ? s.candidates : []));
  const pageCandidates = allCandidates.filter((c) => c.pageIndex === pageIndex);
  const pageMasks = review.masks.filter((m) => m.pageIndex === pageIndex);

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Privacy Document Shield</h1>
          <p className="tagline">v0.1 prototype · processing stays in this browser tab</p>
        </div>
        <span className="badge" title="No upload: intake, OCR and detection run locally">
          Local only
        </span>
      </header>

      <div className="layout">
        <aside className="sidebar" aria-label="Controls">
          <section className="panel" aria-labelledby="h-doc">
            <h2 id="h-doc">1. Document</h2>
            <FilePicker key={inputKey} disabled={view.phase === 'loading'} onFile={handleFile} maxBytes={limits.maxFileBytes} />
            {view.phase === 'error' && view.errorMessage && (
              <p className="error" role="alert" data-testid="intake-error">
                {view.errorMessage}
              </p>
            )}
            {view.doc && page && (
              <dl className="doc-meta" data-testid="doc-meta">
                <dt>Type</dt>
                <dd data-testid="doc-kind">{KIND_LABEL[view.doc.kind]}</dd>
                <dt>Size</dt>
                <dd>{formatBytes(view.doc.fileSizeBytes)}</dd>
                <dt>Raster</dt>
                <dd data-testid="doc-dimensions">
                  {page.widthPx} × {page.heightPx} px
                </dd>
                <dt>Page</dt>
                <dd data-testid="page-indicator">
                  {pageIndex + 1} of {view.doc.pageCount}
                </dd>
              </dl>
            )}
            {view.doc && view.doc.pageCount > 1 && (
              <div className="page-nav" role="group" aria-label="Page selection">
                <button
                  type="button"
                  onClick={() => goToPage(pageIndex - 1)}
                  disabled={pageIndex === 0 || ocrRunning || exporting || view.pageLoading}
                >
                  ← Previous page
                </button>
                <button
                  type="button"
                  onClick={() => goToPage(pageIndex + 1)}
                  disabled={pageIndex >= view.doc.pageCount - 1 || ocrRunning || exporting || view.pageLoading}
                >
                  Next page →
                </button>
              </div>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => resetSession('Session reset. Document, OCR results and masks were cleared.')}
              disabled={view.phase === 'empty'}
            >
              Reset session
            </button>
          </section>

          <OcrPanel
            enabled={view.phase === 'ready' && !!page && !view.pageLoading && !exporting}
            pageIndex={pageIndex}
            state={pageOcr}
            onRun={runOcr}
            onCancel={cancelOcr}
          />

          <CandidateList
            candidates={allCandidates}
            currentPage={pageIndex}
            maskedCandidateIds={new Set(review.masks.map((m) => m.candidateId).filter((x): x is string => !!x))}
            onAddMask={(c) => dispatchReview({ type: 'add-from-candidate', candidate: c })}
          />

          <ReviewPanel
            state={review}
            enabled={view.phase === 'ready'}
            currentPage={pageIndex}
            selectedMaskId={selectedMaskId}
            onAddManual={() => dispatchReview({ type: 'add-manual', pageIndex })}
            onAddAllSuggestions={() =>
              pageCandidates.forEach((c) => dispatchReview({ type: 'add-from-candidate', candidate: c }))
            }
            canAddSuggestions={pageCandidates.length > 0}
            onDelete={(id) => {
              dispatchReview({ type: 'delete', id });
              setSelectedMaskId(null);
            }}
            onApprove={() => dispatchReview({ type: 'approve' })}
          />

          <ExportPanel
            gate={view.phase === 'ready' ? exportGate(review) : { available: false, reason: 'Open a document first.' }}
            busy={ocrRunning || view.pageLoading}
            state={exportState}
            onExport={handleExport}
          />
        </aside>

        <main className="main" aria-label="Document preview">
          {view.phase === 'empty' && (
            <div className="placeholder">
              <p>Choose a PNG, JPEG or PDF to preview it here.</p>
              <p className="muted">Use synthetic test documents only. Nothing is uploaded.</p>
            </div>
          )}
          {view.phase === 'loading' && (
            <div className="placeholder" aria-busy="true">
              <p>Checking and decoding the document…</p>
            </div>
          )}
          {view.phase === 'error' && (
            <div className="placeholder">
              <p>No document is open.</p>
            </div>
          )}
          {view.phase === 'ready' && page && (
            <>
              <div className="legend" aria-hidden="true">
                <span className="legend-item"><span className="swatch suggestion" />Suggestion (not a redaction)</span>
                <span className="legend-item"><span className="swatch mask" />Editor mask (applied only when exported)</span>
              </div>
              <DocumentPreview
                page={page}
                candidates={pageCandidates}
                masks={pageMasks}
                selectedMaskId={selectedMaskId}
                onSelectMask={setSelectedMaskId}
                onUpdateMask={(id, region) => dispatchReview({ type: 'update', id, region })}
                onDeleteMask={(id) => {
                  dispatchReview({ type: 'delete', id });
                  setSelectedMaskId(null);
                }}
              />
            </>
          )}
        </main>
      </div>

      <footer className="app-footer">
        <p>
          Limitations: detection is pattern-based (email, formatted US phone, calendar dates) and can miss or
          wrongly flag text. Highlights are suggestions. Only approved masks are burned into an exported PDF, and
          anything not masked stays visible; output checks do not guarantee anonymity.
        </p>
      </footer>

      <div className="sr-only" role="status" aria-live="polite" data-testid="announcer">
        {announcement}
      </div>
    </div>
  );
}
