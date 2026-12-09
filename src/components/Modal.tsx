import { useEffect, useRef, type ReactNode } from 'react';
import { IconX } from './icons';

/**
 * Native modal <dialog> (focus containment, Escape, inert background are
 * provided by the browser). `dismissible=false` blocks Escape while busy.
 */
export function Modal(props: {
  open: boolean;
  title: string;
  onClose(): void;
  dismissible?: boolean;
  size?: 'md' | 'lg';
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dismissible = props.dismissible ?? true;
  const titleId = `dlg-${props.testId ?? 'modal'}-title`;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);

  return (
    <dialog
      ref={ref}
      className={`modal modal-${props.size ?? 'md'}`}
      aria-labelledby={titleId}
      data-testid={props.testId}
      onCancel={(e) => {
        e.preventDefault();
        if (dismissible) props.onClose();
      }}
    >
      {props.open && (
        <>
          <div className="modal-head">
            <h2 id={titleId}>{props.title}</h2>
            <button type="button" className="btn btn-icon" onClick={props.onClose} disabled={!dismissible} aria-label="Close">
              <IconX />
            </button>
          </div>
          <div className="modal-body">{props.children}</div>
          {props.footer && <div className="modal-foot">{props.footer}</div>}
        </>
      )}
    </dialog>
  );
}
