import { useRef, useState, type DragEvent } from 'react';
import { IconAlert, IconDocument, IconInfo, IconLock, IconSpinner } from './icons';

/** "20 MB" rather than "20.0 MB" for whole numbers (binary MB, as enforced by intake). */
function sizeLimit(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}

/**
 * Home screen: one task, one drop target. The whole screen accepts a dropped
 * file; the panel highlights while a file is dragged over the window. The
 * <input type=file> lives in App (always mounted) and is opened via `onChoose`.
 * Detailed limits live in the requirements tooltip and in Help.
 */
export function UploadScreen(props: {
  loading: boolean;
  error: string | null;
  maxBytes: number;
  maxPages: number;
  maxPagePixels: number;
  onChoose(): void;
  onFile(file: File): void;
}) {
  const [over, setOver] = useState(false);
  const depth = useRef(0); // dragenter/dragleave fire for every child; count them

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragEnter = (e: DragEvent<HTMLElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth.current += 1;
    if (!props.loading) setOver(true);
  };
  const onDragLeave = () => {
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setOver(false);
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    depth.current = 0;
    setOver(false);
    if (props.loading) return;
    const file = e.dataTransfer.files[0];
    if (file) props.onFile(file);
  };

  const requirements = `PDFs up to ${props.maxPages} pages. Password-protected PDFs are not supported. Images up to ${props.maxPagePixels / 1_000_000} megapixels.`;

  return (
    <main
      className="home"
      aria-labelledby="home-title"
      onDragEnter={onDragEnter}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="home-col">
        <header className="home-head">
          <h1 id="home-title">Redact a document</h1>
          <p>Remove sensitive information from PDFs and images.</p>
        </header>

        <section
          className={`drop${over ? ' is-over' : ''}${props.loading ? ' is-busy' : ''}`}
          data-testid="dropzone"
          data-over={over}
          aria-label="Drop area for a PDF or image"
          aria-busy={props.loading}
          onClick={() => {
            if (!props.loading) props.onChoose();
          }}
        >
          {props.loading ? (
            <div className="drop-body" role="status">
              <span className="drop-glyph">
                <IconSpinner size={22} />
              </span>
              <p className="drop-title">Opening file…</p>
            </div>
          ) : (
            <div className="drop-body">
              <span className="drop-glyph">
                <IconDocument size={40} />
              </span>
              <p className="drop-title">{over ? 'Release to open' : 'Drop your file here'}</p>
              <p className="drop-or">
                or
              </p>
              <button
                type="button"
                className="btn btn-primary drop-button"
                onClick={(e) => {
                  e.stopPropagation();
                  props.onChoose();
                }}
                data-testid="choose-document"
              >
                Choose file
              </button>
            </div>
          )}
        </section>

        {props.error && (
          <div className="home-error" role="alert" data-testid="intake-error">
            <IconAlert size={16} />
            <span>{props.error}</span>
          </div>
        )}

        <div className="home-foot">
          <p className="home-formats">
            <span data-testid="formats">PDF, PNG, JPG · Up to {sizeLimit(props.maxBytes)}</span>
            <span className="tip">
              <button type="button" className="tip-trigger" aria-label="File requirements" aria-describedby="file-req">
                <IconInfo size={14} />
              </button>
              <span role="tooltip" id="file-req" className="tip-body">
                {requirements}
              </span>
            </span>
          </p>
          <p className="home-privacy" data-testid="privacy-note">
            <IconLock size={13} />
            Files are processed on your device, not uploaded.
          </p>
        </div>
      </div>
    </main>
  );
}
