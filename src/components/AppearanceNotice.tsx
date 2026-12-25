import type { AppearanceRegion, AppearanceScan } from '../modules/inspection/annotationAppearance';
import { appearanceLabel } from '../modules/inspection/annotationAppearance';
import { pageList, plural } from './labels';
import { IconAlert, IconCheck, IconInfo, IconRedact, IconSpinner } from './icons';

/** "Page 1: Text box comment, Form field (text field)" lines. */
function byPage(regions: readonly AppearanceRegion[]) {
  const m = new Map<number, string[]>();
  for (const r of regions) m.set(r.pageIndex, [...(m.get(r.pageIndex) ?? []), appearanceLabel(r)]);
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

const areas = (n: number) => plural(n, 'annotation or form area', 'annotation or form areas');

/** Review dialog: visible annotation/form areas must be redacted or explicitly kept. */
export function AppearanceReviewNotice(props: {
  scan: AppearanceScan;
  uncovered: AppearanceRegion[];
  acknowledged: boolean;
  onAcknowledge(value: boolean): void;
  onRedactAll(): void;
}) {
  const { scan, uncovered } = props;
  if (scan.status === 'not-applicable') return null;
  if (scan.status === 'pending')
    return (
      <div className="inline-alert is-warn" role="status" data-testid="appearance-pending">
        <IconSpinner />
        <span>
          Checking annotations and form fields (page {Math.min(scan.checked + 1, scan.total)} of {scan.total})…
        </span>
      </div>
    );
  if (scan.status === 'failed')
    return (
      <div className="inline-alert is-error" role="alert" data-testid="appearance-failed">
        <IconAlert />
        <span>
          Annotations and form fields on {scan.pages.length === 1 ? 'page' : 'pages'} {pageList(scan.pages)} could not
          be checked. Export is blocked because it is not possible to show you what they draw on the page.
        </span>
      </div>
    );
  if (scan.regions.length === 0) return null;
  if (uncovered.length === 0)
    return (
      <div className="inline-alert" role="status" data-testid="appearance-covered">
        <IconCheck />
        <span>All {areas(scan.regions.length)} drawn on the page are covered by redactions.</span>
      </div>
    );
  return (
    <div className="inline-alert is-warn" data-testid="appearance-warning" data-uncovered={uncovered.length}>
      <IconAlert />
      <div>
        <p>
          <strong>
            {uncovered.length === 1 ? '1 annotation or form area is' : `${uncovered.length} annotation or form areas are`}{' '}
            drawn on the page and will stay visible in the export.
          </strong>
        </p>
        <p>
          Comments, form fields and other annotations can show text or drawings on the page. They are part of the page
          image and were scanned like other text, but anything you don&rsquo;t redact stays visible. The output checks
          cannot tell whether these areas contain sensitive information. They are outlined on the page.
        </p>
        <ul className="appearance-list" data-testid="appearance-list">
          {byPage(uncovered).map(([p, labels]) => (
            <li key={p}>
              Page {p + 1}: {labels.join(', ')}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary btn-sm" onClick={props.onRedactAll} data-testid="appearance-redact-all">
          <IconRedact size={15} /> Redact {uncovered.length === 1 ? 'this area' : `all ${uncovered.length} areas`}
        </button>
        <label className="confirm-check">
          <input
            type="checkbox"
            checked={props.acknowledged}
            onChange={(e) => props.onAcknowledge(e.currentTarget.checked)}
            data-testid="appearance-ack-checkbox"
          />
          <span>I checked {uncovered.length === 1 ? 'this area' : 'these areas'}. Keep {uncovered.length === 1 ? 'it' : 'them'} visible in the export.</span>
        </label>
      </div>
    </div>
  );
}

/** Side panel: where annotation/form appearances are and a one-click redaction. */
export function AppearancePanel(props: { scan: AppearanceScan; uncovered: AppearanceRegion[]; onRedactAll(): void }) {
  const { scan, uncovered } = props;
  if (scan.status === 'failed')
    return (
      <section className="hidden-info has-found" data-testid="appearance-panel" data-status="failed">
        <p className="warn-text small">
          <IconAlert size={14} /> Annotations and form fields could not be checked on {scan.pages.length === 1 ? 'page' : 'pages'}{' '}
          {pageList(scan.pages)}. Export is blocked.
        </p>
      </section>
    );
  if (scan.status !== 'done' || scan.regions.length === 0) return null;
  return (
    <section className="hidden-info has-found" data-testid="appearance-panel" data-status="done" data-regions={scan.regions.length}>
      <div className="hidden-head is-static">
        <span className="group-title">Annotations &amp; form fields</span>
        <span className="group-count">{plural(scan.regions.length, 'area')} on the page</span>
      </div>
      <div className="hidden-body">
        <p className="muted small">
          <IconInfo size={14} /> Their appearance is part of the page (outlined in the document) and stays visible in the
          export unless you redact it. Comment text that is not drawn on the page is not exported.
        </p>
        <ul className="appearance-list small">
          {byPage(scan.regions).map(([p, labels]) => (
            <li key={p}>
              Page {p + 1}: {labels.join(', ')}
            </li>
          ))}
        </ul>
        {uncovered.length > 0 ? (
          <button type="button" className="btn btn-secondary btn-block" onClick={props.onRedactAll} data-testid="appearance-panel-redact">
            <IconRedact size={15} /> Redact {uncovered.length === scan.regions.length ? 'all' : `${uncovered.length} remaining`}{' '}
            {uncovered.length === 1 ? 'area' : 'areas'}
          </button>
        ) : (
          <p className="small" data-testid="appearance-panel-covered">
            <IconCheck size={14} /> All areas are covered by redactions.
          </p>
        )}
      </div>
    </section>
  );
}
