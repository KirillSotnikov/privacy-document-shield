import { useLayoutEffect, useRef } from 'react';

/**
 * Mounts a canvas owned by someone else (no copy, no data URL). The owner is
 * responsible for releasing it; this component only attaches/detaches it.
 */
export function CanvasMount({ canvas, className }: { canvas: HTMLCanvasElement | null; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    if (canvas) el.replaceChildren(canvas);
    else el.replaceChildren();
    return () => {
      el.replaceChildren();
    };
  }, [canvas]);
  return <div ref={host} className={className} aria-hidden="true" />;
}
