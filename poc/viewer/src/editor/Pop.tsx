import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A small drop-down panel behind one button, for the things most people never need. Closes on outside click or Esc. */
export function Pop({
  label,
  children,
  up = false,
  right = false,
}: {
  label: string;
  children: ReactNode | ((close: () => void) => ReactNode);
  /** open upward (for a bar at the bottom of the screen) */
  up?: boolean;
  /** line the panel up with the button's right edge */
  right?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const close = () => setOpen(false);
  return (
    <div className="pop" ref={ref}>
      <button className={open ? 'on' : ''} onClick={() => setOpen(!open)} aria-expanded={open}>
        {label} <span aria-hidden>▾</span>
      </button>
      {open && <div className={`pop-panel${up ? ' up' : ''}${right ? ' right' : ''}`}>{typeof children === 'function' ? children(close) : children}</div>}
    </div>
  );
}
