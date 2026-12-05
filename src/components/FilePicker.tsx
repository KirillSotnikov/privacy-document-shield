import { useState, type DragEvent } from 'react';
import { formatBytes } from './labels';

/** File selection by button or drag-and-drop. Exactly one file is accepted. */
export function FilePicker(props: { disabled: boolean; maxBytes: number; onFile(file: File): void }) {
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (props.disabled) return;
    const file = e.dataTransfer.files[0];
    if (file) props.onFile(file);
  };
  return (
    <div
      className={`dropzone${over ? ' over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <label className="file-label">
        <span className="button-like">Choose file…</span>
        <input
          className="visually-hidden-input"
          type="file"
          accept=".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf"
          aria-label="Choose document (PNG, JPEG or PDF)"
          data-testid="file-input"
          disabled={props.disabled}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) props.onFile(file);
          }}
        />
      </label>
      <p className="hint">or drop a file here · PNG, JPEG or unencrypted PDF · up to {formatBytes(props.maxBytes)}</p>
    </div>
  );
}
