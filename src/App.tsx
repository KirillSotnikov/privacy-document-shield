/**
 * Privacy Document Shield — application shell.
 *
 * State is split by concern (see docs/UX_IMPLEMENTATION_REPORT.md §3):
 *  - document session: LoadedDocument (ref + state), DocInfo, generation guard
 *  - page rendering:   PageView components (lazy preview rasters, local state)
 *  - scanning:         ScanController (sequential OCR + detection) → processing reducer
 *  - draft redactions + approval + undo/redo: review reducer
 *  - export/verification: exportState + object URL (revoked on change/reset)
 *
 * Every async callback checks the generation captured when it started, so a
 * reset, a cancel or a newly opened document can never receive stale results.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { NormalizedRect } from './types/contracts';
import { DEFAULT_LIMITS } from './modules/intake/limits';
import { toSafeError } from './modules/intake/errors';
import { loadDocument, type LoadedDocument } from './modules/session/documentLoader';
import { createGenerationGuard } from './modules/session/generation';
import { initialProcessingState, processingReducer, summarizeProcessing } from './modules/session/processing';
import { ScanController } from './modules/session/scanController';
import { releaseCanvas } from './modules/renderer/image';
import { OcrCancelledError, OcrEngine } from './modules/ocr/ocrEngine';
import { applyProfile, createEngine, PROFILES, type DetectionProfile } from './modules/detection';
import { analyzeOcrPage, type PageAnalysis } from './modules/detection/pagePipeline';
import { searchPages } from './modules/detection/search';
import {
  acknowledgementKey,
  appearanceGate,
  uncoveredRegions,
  type AppearanceGate,
  type AppearanceRegion,
  type AppearanceScan,
} from './modules/inspection/annotationAppearance';
import type { Candidate, DocumentFinding } from './modules/detection/types';
import { BarcodeScanner } from './modules/visual/barcodeScanner';
import {
  approvalStatus,
  exportGate,
  initialReviewState,
  reviewCounts,
  reviewReducer,
  selectedMasks,
  type ExportGate,
  type Redaction,
  type ReviewAction,
} from './modules/review/review';
import { ExportCancelledError, exportMaskedPdf, type ExportStage } from './modules/exporter/exportMaskedPdf';
import { exportMaskedPng } from './modules/exporter/exportMaskedPng';
import { redactedFileName } from './modules/exporter/filename';
import { activeTestFault, appearanceCheckFault } from './modules/exporter/testFaults';
import { AppHeader } from './components/AppHeader';
import { UploadScreen } from './components/UploadScreen';
import { DocumentInfoBar, type DocInfo } from './components/DocumentInfoBar';
import { PageSidebar } from './components/PageSidebar';
import { DocumentViewer, type NavRequest } from './components/DocumentViewer';
import { SensitivePanel } from './components/SensitivePanel';
import { ReviewDialog, type ExportFormat, type ExportState } from './components/ReviewDialog';
import { HelpDialog } from './components/HelpDialog';
import { ProfileDialog } from './components/ProfileDialog';
import { isLowConfidence } from './components/SensitivePanel';
import type { SearchOutcome } from './components/FindRedact';
import { Modal } from './components/Modal';
import { Toasts, type Toast } from './components/Toasts';
import type { Tool, ViewMode } from './components/RedactionLayer';
import { KIND_LABEL, plural } from './components/labels';
import { IconPanelLeft, IconPanelRight } from './components/icons';

const limits = DEFAULT_LIMITS;
/** Thumbnail width in device pixels. */
const THUMB_PX = 168;

type Phase = 'empty' | 'loading' | 'open';
type DialogName = 'none' | 'review' | 'confirm-new' | 'help' | 'profile';

/** Stateless detection engine shared by all sessions (holds no document data). */
const detectionEngine = createEngine();

/** Start a download of an object URL without a second click. */
function triggerDownload(url: string, fileName: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}


const EMPTY_REGIONS: AppearanceRegion[] = [];

/** Pending or failed annotation checks block first; then the normal review gate; then the visible-area confirmation. */
function combineGates(base: ExportGate, appearance: AppearanceGate): ExportGate {
  if (!appearance.available && !appearance.needsAcknowledgement) return { available: false, reason: appearance.reason };
  if (!base.available) return base;
  if (!appearance.available) return { available: false, reason: appearance.reason };
  return base;
}

export default function App() {
  const guard = useRef(createGenerationGuard());
  const docRef = useRef<LoadedDocument | null>(null);
  const scanRef = useRef<ScanController | null>(null);
  const engineRef = useRef<OcrEngine | null>(null);
  const thumbsRef = useRef<HTMLCanvasElement[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportTokenRef = useRef(0);
  const exportUrlRef = useRef<string | null>(null);
  const exportBusyRef = useRef(false);
  const toastId = useRef(0);
  /** Per-page detection results (text for search, profile-independent candidates). Memory only; cleared on reset. */
  const analysisRef = useRef(new Map<number, PageAnalysis>());
  const barcodeRef = useRef<BarcodeScanner | null>(null);
  const profileRef = useRef<DetectionProfile>(PROFILES.general);

  const [phase, setPhase] = useState<Phase>('empty');
  const [sessionId, setSessionId] = useState(0);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [docInfo, setDocInfo] = useState<DocInfo | null>(null);
  const [thumbs, setThumbs] = useState<(HTMLCanvasElement | null)[]>([]);
  const [processing, dispatchProcessing] = useReducer(processingReducer, initialProcessingState);
  const [review, dispatchReview] = useReducer(reviewReducer, initialReviewState);
  const [exportState, setExportState] = useState<ExportState>({ status: 'idle' });
  /** Output format; PNG is offered for single-page documents only. */
  const [exportFormat, setExportFormat] = useState<ExportFormat>('pdf');
  const [activeIdRaw, setActiveId] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [viewMode, setViewMode] = useState<ViewMode>('review');
  const [currentPage, setCurrentPage] = useState(0);
  const [nav, setNav] = useState<NavRequest | null>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [dialog, setDialog] = useState<DialogName>('none');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [inputKey, setInputKey] = useState(0);
  const [profile, setProfile] = useState<DetectionProfile>(PROFILES.general);
  const [showLow, setShowLow] = useState(false);
  const [docFindings, setDocFindings] = useState<DocumentFinding[]>([]);
  const [pageFindings, setPageFindings] = useState<Record<number, DocumentFinding[]>>({});
  /** Find & Redact matches the user chose to redact (they are not part of any scanned page's results). */
  const [searchCandidates, setSearchCandidates] = useState<Candidate[]>([]);
  /** Visible annotation and form-field areas (PDF only); export waits for this check. */
  const [appearance, setAppearance] = useState<AppearanceScan>({ status: 'not-applicable' });
  /** The uncovered set the user confirmed to keep visible (see acknowledgementKey). */
  const [appearanceAck, setAppearanceAck] = useState<string | null>(null);

  const summary = useMemo(() => summarizeProcessing(processing), [processing]);
  const counts = useMemo(() => reviewCounts(review), [review]);
  const approval = approvalStatus(review);
  const masks = useMemo(() => selectedMasks(review), [review]);
  const uncovered = useMemo(() => uncoveredRegions(appearance, masks), [appearance, masks]);
  const gate = combineGates(exportGate(review, summary), appearanceGate(appearance, uncovered, appearanceAck));
  const candidates = useMemo(() => {
    const m = new Map<string, Candidate>();
    for (const p of processing.pages) for (const c of p.candidates) m.set(c.id, c);
    for (const c of searchCandidates) m.set(c.id, c);
    return m;
  }, [processing, searchCandidates]);
  const findings = useMemo(
    () => [...docFindings, ...Object.keys(pageFindings).sort((a, b) => +a - +b).flatMap((k) => pageFindings[+k]!)],
    [docFindings, pageFindings],
  );
  // Less likely, unselected suggestions are kept off the page unless the user asks to see them.
  const visibleRedactions = useMemo(
    () => (showLow ? review.redactions : review.redactions.filter((r) => r.selected || !isLowConfidence(r, candidates))),
    [review.redactions, candidates, showLow],
  );

  // The editing selection only refers to redactions that still exist (undo/delete may remove them).
  const activeId = activeIdRaw && review.redactions.some((r) => r.id === activeIdRaw) ? activeIdRaw : null;

  // Latest values for callbacks that must not be recreated on every change.
  const latest = useRef({ review, summary, docInfo, gate, exportFormat, appearance, appearanceAck, uncovered });
  useLayoutEffect(() => {
    latest.current = { review, summary, docInfo, gate, exportFormat, appearance, appearanceAck, uncovered };
  });

  const announce = useCallback((text: string) => setAnnouncement(text), []);
  const toast = useCallback((tone: Toast['tone'], text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Session lifecycle                                                      */
  /* ---------------------------------------------------------------------- */

  /** Invalidate any running export and revoke a finished export's object URL. */
  const clearExport = useCallback(() => {
    exportTokenRef.current++;
    exportBusyRef.current = false;
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    exportUrlRef.current = null;
    setExportState({ status: 'idle' });
    setExportFormat('pdf');
  }, []);

  /** Synchronously detach and release everything owned by the current session. */
  const teardown = useCallback(() => {
    clearExport();
    scanRef.current?.dispose();
    scanRef.current = null;
    const engine = engineRef.current;
    engineRef.current = null;
    void engine?.terminate();
    thumbsRef.current.forEach(releaseCanvas);
    thumbsRef.current = [];
    analysisRef.current.clear();
    barcodeRef.current?.dispose();
    barcodeRef.current = null;
    const d = docRef.current;
    docRef.current = null;
    void d?.dispose();
  }, [clearExport]);

  useEffect(() => teardown, [teardown]);

  // A file dropped outside the drop area must never make the browser navigate
  // away from the app (which would discard an open review).
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => {
      window.removeEventListener('dragover', block);
      window.removeEventListener('drop', block);
    };
  }, []);

  const clearUi = useCallback(() => {
    dispatchReview({ type: 'reset' });
    dispatchProcessing({ type: 'reset' });
    setDoc(null);
    setDocInfo(null);
    setThumbs([]);
    setActiveId(null);
    setTool('select');
    setViewMode('review');
    setCurrentPage(0);
    setNav(null);
    setDialog('none');
    setShowLow(false);
    setDocFindings([]);
    setPageFindings({});
    setSearchCandidates([]);
    setAppearance({ status: 'not-applicable' });
    setAppearanceAck(null);
  }, []);

  const resetSession = useCallback(
    (message: string) => {
      guard.current.next();
      teardown();
      clearUi();
      setPhase('empty');
      setIntakeError(null);
      setInputKey((k) => k + 1);
      announce(message);
    },
    [teardown, clearUi, announce],
  );

  const startThumbnails = useCallback(async (d: LoadedDocument, gen: number) => {
    const width = Math.round(THUMB_PX * Math.min(2, window.devicePixelRatio || 1));
    for (let i = 0; i < d.pageCount; i++) {
      if (!guard.current.isCurrent(gen)) return;
      try {
        const c = await d.renderPreview(i, width);
        if (!guard.current.isCurrent(gen)) return releaseCanvas(c);
        c.className = 'thumb-canvas';
        thumbsRef.current.push(c);
        setThumbs((t) => {
          const next = t.slice();
          next[i] = c;
          return next;
        });
      } catch {
        // A missing thumbnail is cosmetic; the page itself reports render errors.
      }
    }
  }, []);

  const startScan = useCallback(
    (d: LoadedDocument, gen: number) => {
      const engine = (engineRef.current ??= new OcrEngine());
      const live = () => guard.current.isCurrent(gen);
      const scan = new ScanController(
        {
          getPage: (i) => d.getPage(i),
          releasePage: (p) => d.releasePage(p),
          recognize: (page, o) =>
            engine.run(page.canvas, page.pageIndex, {
              signal: o.signal,
              timeoutMs: limits.ocrTimeoutMs,
              onProgress: (p) => o.onProgress(p.status, p.progress),
            }),
          detect: async (r, page) => {
            // Native PDF text (exact characters) is used only where OCR corroborates it is visible.
            const native = d.kind === 'pdf' ? await d.nativeText(r.pageIndex).catch(() => null) : null;
            const extraFindings: DocumentFinding[] = [];
            if (d.kind === 'pdf' && native === null) {
              extraFindings.push({ id: `native-p${r.pageIndex}`, kind: 'native-text', status: 'failed', pageIndex: r.pageIndex, label: `Embedded text on page ${r.pageIndex + 1}`, detail: 'The embedded text could not be read; only the visible (OCR) text was checked.' });
            }
            let visual: Awaited<ReturnType<BarcodeScanner['scan']>> = [];
            try {
              visual = await (barcodeRef.current ??= new BarcodeScanner()).scan(page);
            } catch {
              extraFindings.push({ id: `barcode-p${r.pageIndex}`, kind: 'barcode-check', status: 'failed', pageIndex: r.pageIndex, label: `QR code and barcode check on page ${r.pageIndex + 1}`, detail: 'This page could not be checked for QR codes or barcodes. Look for them yourself.' });
            }
            if (!live()) return [];
            const analysis = analyzeOcrPage(detectionEngine, r, { native, visual });
            analysisRef.current.set(r.pageIndex, analysis);
            setPageFindings((f) => ({ ...f, [r.pageIndex]: [...analysis.findings, ...extraFindings] }));
            return applyProfile(analysis.analyzed, profileRef.current);
          },
          isCancellation: (e) => e instanceof OcrCancelledError,
        },
        {
          onPageStarted: (i) => {
            if (live()) dispatchProcessing({ type: 'page-started', pageIndex: i });
          },
          onPageProgress: (i, stage, progress) => {
            if (live()) dispatchProcessing({ type: 'page-progress', pageIndex: i, stage, progress });
          },
          onPageDone: (i, candidates, s) => {
            if (!live()) return;
            dispatchProcessing({ type: 'page-done', pageIndex: i, candidates, summary: s });
            dispatchReview({ type: 'add-suggestions', candidates });
          },
          onPageFailed: (i, message) => {
            if (!live()) return;
            dispatchProcessing({ type: 'page-failed', pageIndex: i, message });
            announce(`Page ${i + 1} could not be scanned. ${message}`);
          },
          onIdle: () => undefined,
        },
      );
      scanRef.current = scan;
      scan.enqueue(Array.from({ length: d.pageCount }, (_, i) => i));
    },
    [announce],
  );

  /**
   * Find areas where annotation or form-field appearances are drawn on the page.
   * Any page that cannot be analysed blocks export (fail closed).
   */
  const checkAppearances = useCallback(async (d: LoadedDocument, gen: number) => {
    const regions: AppearanceRegion[] = [];
    const failed: number[] = [];
    let annotations = 0;
    let notVisible = 0;
    for (let i = 0; i < d.pageCount; i++) {
      try {
        if (i === 0 && appearanceCheckFault()) throw new Error('test fault');
        const r = await d.annotationAppearance(i);
        if (r) {
          regions.push(...r.regions);
          annotations += r.annotations;
          notVisible += r.notVisible;
        }
      } catch {
        failed.push(i);
      }
      if (!guard.current.isCurrent(gen)) return;
      setAppearance({ status: 'pending', checked: i + 1, total: d.pageCount });
    }
    setAppearance(failed.length ? { status: 'failed', pages: failed } : { status: 'done', annotations, notVisible, regions });
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      const gen = guard.current.next();
      teardown();
      clearUi();
      setPhase('loading');
      setIntakeError(null);
      announce('Preparing document…');
      let d: LoadedDocument | null = null;
      try {
        d = await loadDocument(file, limits);
        if (!guard.current.isCurrent(gen)) return void d.dispose();
        const pageSizes = [];
        for (let i = 0; i < d.pageCount; i++) pageSizes.push(await d.getPageSize(i));
        if (!guard.current.isCurrent(gen)) return void d.dispose();
        docRef.current = d;
        setDoc(d);
        setSessionId(gen);
        setDocInfo({ name: file.name, kind: d.kind, pageCount: d.pageCount, fileSizeBytes: d.fileSizeBytes, pageSizes });
        dispatchProcessing({ type: 'init', pageCount: d.pageCount });
        void d
          .inspectHiddenContent()
          .then((f) => {
            if (guard.current.isCurrent(gen)) setDocFindings(f);
          })
          .catch(() => {
            if (guard.current.isCurrent(gen))
              setDocFindings([{ id: 'inspect-failed', kind: 'inspection', status: 'failed', label: 'Hidden content check', detail: 'Metadata and hidden content could not be checked.' }]);
          });
        if (d.kind === 'pdf') {
          setAppearance({ status: 'pending', checked: 0, total: d.pageCount });
          void checkAppearances(d, gen);
        }
        setLeftOpen(d.pageCount > 1 && window.innerWidth >= 960);
        setRightOpen(true);
        setPhase('open');
        announce(`Document opened: ${KIND_LABEL[d.kind]}, ${plural(d.pageCount, 'page')}. Scanning started.`);
        void startThumbnails(d, gen);
        startScan(d, gen);
      } catch (err) {
        if (d && docRef.current !== d) void d.dispose();
        if (!guard.current.isCurrent(gen)) return;
        const safe = toSafeError(err, 'read-failed');
        setPhase('empty');
        setIntakeError(safe.message);
        announce(safe.message);
        setInputKey((k) => k + 1);
      }
    },
    [teardown, clearUi, announce, startThumbnails, startScan, checkAppearances],
  );

  /* ---------------------------------------------------------------------- */
  /* Scanning                                                               */
  /* ---------------------------------------------------------------------- */

  const cancelScan = useCallback(() => {
    if (!scanRef.current?.running) return;
    scanRef.current.cancel();
    dispatchProcessing({ type: 'cancelled' });
    announce('Scanning stopped. Pages that were not scanned are listed in the side panel.');
  }, [announce]);

  const retryPages = useCallback((pages: number[]) => {
    dispatchProcessing({ type: 'retry', pageIndexes: pages });
    scanRef.current?.enqueue(pages);
  }, []);

  // Completion notice when a scan run ends.
  const wasScanning = useRef(false);
  useEffect(() => {
    if (phase !== 'open') {
      wasScanning.current = false;
      return;
    }
    if (wasScanning.current && !summary.inProgress) {
      const found = latest.current.review.redactions.filter((r) => r.source === 'candidate').length;
      const text = summary.complete
        ? `${summary.done} of ${summary.total} ${summary.total === 1 ? 'page' : 'pages'} scanned · ${plural(found, 'potentially sensitive field')} found.`
        : `Scanning finished with ${summary.done} of ${summary.total} pages scanned. Check the pages listed in the side panel.`;
      toast(summary.complete ? 'success' : 'error', text);
      announce(text);
    }
    wasScanning.current = summary.inProgress;
  }, [phase, summary.inProgress, summary.complete, summary.done, summary.total, toast, announce]);

  /* ---------------------------------------------------------------------- */
  /* Review                                                                 */
  /* ---------------------------------------------------------------------- */

  // Any change to the redaction set withdraws a finished or running export.
  const lastRevision = useRef(review.revision);
  useEffect(() => {
    if (lastRevision.current === review.revision) return;
    lastRevision.current = review.revision;
    clearExport();
  }, [review.revision, clearExport]);

  const onActivate = useCallback((id: string | null) => setActiveId(id), []);
  const onUpdate = useCallback((id: string, region: NormalizedRect) => dispatchReview({ type: 'update', id, region }), []);
  const onAddManual = useCallback(
    (pageIndex: number, region: NormalizedRect) => {
      const id = `m${latest.current.review.nextId}`;
      dispatchReview({ type: 'add-manual', pageIndex, region });
      setActiveId(id);
      announce(`Manual redaction added on page ${pageIndex + 1}.`);
    },
    [announce],
  );
  /** Add one manual redaction over every visible annotation/form area that is not yet covered. */
  const onRedactAppearances = useCallback(() => {
    const list = latest.current.uncovered;
    if (!list.length) return;
    for (const r of list) dispatchReview({ type: 'add-manual', pageIndex: r.pageIndex, region: r.region });
    setAppearanceAck(null);
    announce(`${plural(list.length, 'redaction')} added over visible annotation and form areas.`);
  }, [announce]);
  const onAcknowledgeAppearances = useCallback((value: boolean) => {
    setAppearanceAck(value ? acknowledgementKey(latest.current.uncovered) : null);
  }, []);
  const onSetSelected = useCallback(
    (id: string, selected: boolean) => dispatchReview({ type: 'set-selected', ids: [id], selected }),
    [],
  );
  const onRemove = useCallback(
    (id: string) => {
      const r = latest.current.review.redactions.find((x) => x.id === id);
      dispatchReview({ type: 'remove', id });
      if (r?.source === 'manual') {
        setActiveId(null);
        announce('Manual redaction deleted.');
      } else if (r) announce('Suggestion kept visible. You can restore it at any time.');
    },
    [announce],
  );
  const onNavigate = useCallback((r: Redaction) => {
    setActiveId(r.id);
    setNav({ pageIndex: r.pageIndex, region: r.region, nonce: Date.now() });
  }, []);
  const goToPage = useCallback((pageIndex: number) => setNav({ pageIndex, nonce: Date.now() }), []);

  /** Profile change: recompute default selection from cached analysis (no OCR, no recognizers). */
  const applyDetectionProfile = useCallback(
    (p: DetectionProfile) => {
      profileRef.current = p;
      setProfile(p);
      setDialog('none');
      const byPage = new Map<number, Candidate[]>();
      for (const [i, a] of analysisRef.current) byPage.set(i, applyProfile(a.analyzed, p));
      dispatchProcessing({ type: 'replace-candidates', byPage });
      dispatchReview({ type: 'replace-suggestions', candidates: [...byPage.values()].flat() });
      announce(`Profile changed to ${p.name}. Automatic selection was updated; your own choices were kept.`);
    },
    [announce],
  );

  const onSearch = useCallback((query: string, wholeWord: boolean): SearchOutcome => {
    const pages = [...analysisRef.current.values()].sort((a, b) => a.pageIndex - b.pageIndex);
    const matches = searchPages(pages.flatMap((a) => a.textPages), query, { wholeWord });
    const scanned = new Set(pages.map((a) => a.pageIndex));
    const total = latest.current.summary.total;
    return {
      matches,
      notSearched: Array.from({ length: total }, (_, i) => i).filter((i) => !scanned.has(i)),
      degraded: pages.filter((a) => a.quality.degraded).map((a) => a.pageIndex),
    };
  }, []);
  const onSearchNavigate = useCallback((c: Candidate) => setNav({ pageIndex: c.pageIndex, region: c.region, nonce: Date.now() }), []);
  const onRedactMatches = useCallback(
    (cs: Candidate[]) => {
      setSearchCandidates((prev) => [...prev, ...cs.filter((c) => !prev.some((p) => p.id === c.id))]);
      dispatchReview({ type: 'add-search-results', candidates: cs });
      announce(`${plural(cs.length, 'match', 'matches')} added to the redactions.`);
    },
    [announce],
  );
  const undo = useCallback(() => dispatchReview({ type: 'undo' } satisfies ReviewAction), []);
  const redo = useCallback(() => dispatchReview({ type: 'redo' } satisfies ReviewAction), []);
  const onCurrentPage = useCallback((i: number) => setCurrentPage(i), []);

  // Keyboard shortcuts (never while typing in a field or while a dialog is open).
  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: KeyboardEvent) => {
      if (dialog !== 'none' || e.defaultPrevented) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && !e.altKey && (key === 'z' || key === 'y')) {
        e.preventDefault();
        dispatchReview({ type: key === 'y' || e.shiftKey ? 'redo' : 'undo' });
      } else if (e.key === 'Escape') {
        if (tool === 'redact') setTool('select');
        else setActiveId(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && activeId && viewMode === 'review' && !mod) {
        e.preventDefault();
        onRemove(activeId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, dialog, tool, activeId, viewMode, onRemove]);

  /* ---------------------------------------------------------------------- */
  /* Export                                                                 */
  /* ---------------------------------------------------------------------- */

  const startExport = useCallback(async () => {
    const d = docRef.current;
    const { review: rv, summary: sm, docInfo: info } = latest.current;
    if (!d || !info || exportBusyRef.current) return; // duplicate exports are ignored
    const { appearance: ap, appearanceAck: ack } = latest.current;
    if (!combineGates(exportGate(rv, sm), appearanceGate(ap, uncoveredRegions(ap, selectedMasks(rv)), ack)).available) return;
    exportBusyRef.current = true;
    if (exportUrlRef.current) URL.revokeObjectURL(exportUrlRef.current);
    exportUrlRef.current = null;
    const gen = guard.current.current();
    const token = ++exportTokenRef.current;
    const live = () => guard.current.isCurrent(gen) && exportTokenRef.current === token;
    const masks = selectedMasks(rv);
    const format: ExportFormat = latest.current.exportFormat === 'png' && d.pageCount === 1 ? 'png' : 'pdf';
    setDialog('review');
    setExportState({ status: 'running', stage: 'applying', page: 1, pageCount: d.pageCount });
    announce('Export started. Applying redactions…');
    try {
      const onStage = (stage: ExportStage, det?: { page: number; pageCount: number }) => {
        if (!live()) return;
        setExportState({ status: 'running', stage, page: det?.page ?? 0, pageCount: det?.pageCount ?? d.pageCount });
        if (stage === 'verifying') announce('Checking exported file…');
      };
      const common = { fault: activeTestFault(), onStage, isCancelled: () => !live() };
      const result = format === 'png' ? await exportMaskedPng(d, masks, common) : await exportMaskedPdf(d, masks, { ...common, limits });
      if (!live()) return;
      if (result.passed) {
        const url = URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: format === 'png' ? 'image/png' : 'application/pdf' }));
        exportUrlRef.current = url;
        const fileName = redactedFileName(info.name, format);
        setExportState({
          status: 'done',
          url,
          fileName,
          format,
          size: result.bytes.length,
          pageCount: result.pageCount,
          maskCount: result.maskCount,
          checks: result.checks,
        });
        triggerDownload(url, fileName);
        announce('Export finished. All output checks passed and the download has started.');
      } else {
        setExportState({ status: 'failed', checks: result.checks });
        announce('Export blocked: a mandatory output check failed. Nothing was downloaded.');
      }
    } catch (err) {
      if (!live() || err instanceof ExportCancelledError) return;
      const safe = toSafeError(err, 'render-failed');
      setExportState({ status: 'error', message: `Export failed. ${safe.message} Nothing was downloaded.` });
      announce('Export failed. Nothing was downloaded.');
    } finally {
      if (exportTokenRef.current === token) exportBusyRef.current = false;
    }
  }, [announce]);

  /** Primary action: export directly when confirmed, otherwise open the review step first. */
  const onExportAction = useCallback(() => {
    if (latest.current.gate.available) void startExport();
    else setDialog('review');
  }, [startExport]);

  /* ---------------------------------------------------------------------- */
  /* New document                                                           */
  /* ---------------------------------------------------------------------- */

  const openPicker = useCallback(() => fileInputRef.current?.click(), []);
  const onNewDocument = useCallback(() => {
    if (phase === 'open' && exportState.status !== 'done') setDialog('confirm-new');
    else resetSession('Document closed. Choose another document to start again.');
  }, [phase, exportState.status, resetSession]);

  const exporting = exportState.status === 'running';
  const headerExportEnabled = phase === 'open' && !summary.inProgress && !exporting;
  const headerHint = summary.inProgress ? 'Available when scanning has finished.' : gate.reason;

  return (
    <div className="app">
      <AppHeader
        documentOpen={phase === 'open'}
        exportEnabled={headerExportEnabled}
        exportHint={headerHint}
        onExport={onExportAction}
        onNewDocument={onNewDocument}
        onHelp={() => setDialog('help')}
      />

      {phase !== 'open' || !doc || !docInfo ? (
        <UploadScreen
          loading={phase === 'loading'}
          error={intakeError}
          maxBytes={limits.maxFileBytes}
          maxPages={limits.maxPdfPages}
          maxPagePixels={limits.maxPagePixels}
          onChoose={openPicker}
          onFile={(f) => void handleFile(f)}
        />
      ) : (
        <div className="workspace-wrap" key={sessionId}>
          <div className="infobar-row">
            <button
              type="button"
              className={`btn btn-icon panel-toggle${leftOpen ? ' is-on' : ''}`}
              onClick={() => setLeftOpen((v) => !v)}
              aria-pressed={leftOpen}
              aria-label={leftOpen ? 'Hide page thumbnails' : 'Show page thumbnails'}
              title={leftOpen ? 'Hide pages' : 'Show pages'}
              data-testid="toggle-pages"
            >
              <IconPanelLeft />
            </button>
            <DocumentInfoBar
              doc={docInfo}
              processing={processing}
              summary={summary}
              detected={counts.suggestions}
              selected={counts.selectedTotal}
              onCancelScan={cancelScan}
            />
            <button
              type="button"
              className={`btn btn-icon panel-toggle${rightOpen ? ' is-on' : ''}`}
              onClick={() => setRightOpen((v) => !v)}
              aria-pressed={rightOpen}
              aria-label={rightOpen ? 'Hide sensitive information panel' : 'Show sensitive information panel'}
              title={rightOpen ? 'Hide panel' : 'Show panel'}
              data-testid="toggle-panel"
            >
              <IconPanelRight />
            </button>
          </div>
          <div className={`workspace${leftOpen ? '' : ' no-left'}${rightOpen ? '' : ' no-right'}`}>
            {leftOpen && (
              <PageSidebar
                pageSizes={docInfo.pageSizes}
                thumbnails={thumbs}
                processing={processing}
                redactions={visibleRedactions}
                currentPage={currentPage}
                onGoTo={goToPage}
              />
            )}
            <DocumentViewer
              doc={doc}
              pageSizes={docInfo.pageSizes}
              processing={processing}
              redactions={visibleRedactions}
              activeId={activeId}
              tool={tool}
              viewMode={viewMode}
              canUndo={review.past.length > 0}
              canRedo={review.future.length > 0}
              nav={nav}
              onToolChange={(t) => {
                setTool(t);
                if (t === 'redact') setActiveId(null);
              }}
              onViewModeChange={(m) => {
                setViewMode(m);
                if (m === 'preview') setTool('select');
              }}
              onUndo={undo}
              onRedo={redo}
              onCurrentPage={onCurrentPage}
              onActivate={onActivate}
              onUpdate={onUpdate}
              onAddManual={onAddManual}
              onSetSelected={onSetSelected}
              onRemove={onRemove}
              appearanceRegions={appearance.status === 'done' ? appearance.regions : EMPTY_REGIONS}
            />
            {rightOpen && (
              <SensitivePanel
                redactions={review.redactions}
                candidates={candidates}
                findings={findings}
                profile={profile}
                showLow={showLow}
                onShowLow={setShowLow}
                onChangeProfile={() => setDialog('profile')}
                onSearch={onSearch}
                onSearchNavigate={onSearchNavigate}
                onRedactMatches={onRedactMatches}
                processing={processing}
                summary={summary}
                counts={counts}
                approval={approval}
                activeId={activeId}
                onNavigate={onNavigate}
                onSetSelected={(ids, selected) => dispatchReview({ type: 'set-selected', ids, selected })}
                onRemove={onRemove}
                onRetry={retryPages}
                onManualReview={(pageIndex, value) => dispatchProcessing({ type: 'manual-review', pageIndex, value })}
                onStartRedact={() => {
                  setViewMode('review');
                  setTool('redact');
                }}
                onOpenReview={() => setDialog('review')}
                appearance={appearance}
                uncoveredAppearances={uncovered}
                onRedactAppearances={onRedactAppearances}
              />
            )}
          </div>
        </div>
      )}

      <input
        key={inputKey}
        ref={fileInputRef}
        className="sr-only"
        type="file"
        tabIndex={-1}
        accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
        aria-label="Choose document (PDF, PNG or JPEG)"
        data-testid="file-input"
        disabled={phase === 'loading'}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void handleFile(file);
        }}
      />

      <ReviewDialog
        open={dialog === 'review'}
        summary={summary}
        processing={processing}
        counts={counts}
        approval={approval}
        gate={gate}
        appearance={appearance}
        uncoveredAppearances={uncovered}
        appearanceAcknowledged={uncovered.length > 0 && appearanceAck === acknowledgementKey(uncovered)}
        onAcknowledgeAppearances={onAcknowledgeAppearances}
        onRedactAppearances={onRedactAppearances}
        exportState={exportState}
        pageCount={docInfo?.pageCount ?? 0}
        exportFormat={exportFormat}
        onFormatChange={setExportFormat}
        onApprove={(v) => dispatchReview({ type: v ? 'approve' : 'revoke-approval' })}
        onExport={() => void startExport()}
        onClose={() => {
          setDialog('none');
          if (exportState.status === 'failed' || exportState.status === 'error') setExportState({ status: 'idle' });
        }}
      />

      <Modal
        open={dialog === 'confirm-new'}
        title="Start a new document?"
        onClose={() => setDialog('none')}
        testId="confirm-new"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setDialog('none')}>
              Keep current document
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => resetSession('Document closed. Review and redactions were discarded.')}
              data-testid="confirm-discard"
            >
              Discard and start over
            </button>
          </>
        }
      >
        <p>
          Your current review, redactions and confirmation will be discarded. Your original file is not changed.
        </p>
      </Modal>

      <HelpDialog open={dialog === 'help'} onClose={() => setDialog('none')} />

      {dialog === 'profile' && (
        <ProfileDialog open current={profile} onApply={applyDetectionProfile} onClose={() => setDialog('none')} />
      )}

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />

      <div className="sr-only" role="status" aria-live="polite" data-testid="announcer">
        {announcement}
      </div>
    </div>
  );
}
