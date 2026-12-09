import { IconAlert, IconCheck, IconInfo, IconX } from './icons';

export interface Toast {
  id: number;
  tone: 'info' | 'success' | 'error';
  text: string;
}

/** Short, non-blocking notifications (also announced through the live region in App). */
export function Toasts(props: { toasts: Toast[]; onDismiss(id: number): void }) {
  return (
    <div className="toasts" aria-live="off">
      {props.toasts.map((t) => (
        <div key={t.id} className={`toast tone-${t.tone}`} data-testid="toast">
          {t.tone === 'success' ? <IconCheck /> : t.tone === 'error' ? <IconAlert /> : <IconInfo />}
          <span>{t.text}</span>
          <button type="button" className="btn btn-icon btn-sm" onClick={() => props.onDismiss(t.id)} aria-label="Dismiss notification">
            <IconX size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
