import { IconDownload, IconHelp, IconLock, IconPlus, IconShield } from './icons';

export function AppHeader(props: {
  documentOpen: boolean;
  exportEnabled: boolean;
  exportHint: string;
  onExport(): void;
  onNewDocument(): void;
  onHelp(): void;
}) {
  return (
    <header className={`app-header${props.documentOpen ? '' : ' is-plain'}`}>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <IconShield size={15} />
        </span>
        <span className="brand-name">Privacy Document Shield</span>
      </div>
      {props.documentOpen && (
        <span
          className="local-note"
          data-testid="local-indicator"
          title="Files, text recognition and redaction stay on this device. Nothing is uploaded."
        >
          <IconLock size={13} /> On this device
        </span>
      )}
      <div className="header-actions">
        <button type="button" className="btn btn-ghost" onClick={props.onHelp} aria-label="How it works and limitations">
          <IconHelp /> <span className="hide-sm">Help</span>
        </button>
        {props.documentOpen && (
          <>
            <button type="button" className="btn btn-secondary" onClick={props.onNewDocument} data-testid="new-document">
              <IconPlus /> <span className="hide-sm">New document</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={props.onExport}
              disabled={!props.exportEnabled}
              title={props.exportHint}
              aria-describedby="header-export-hint"
              data-testid="header-export"
            >
              <IconDownload /> Export &amp; Download
            </button>
            <span id="header-export-hint" className="sr-only">
              {props.exportHint}
            </span>
          </>
        )}
      </div>
    </header>
  );
}
