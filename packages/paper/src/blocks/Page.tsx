import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PAGE_HEIGHT, PAGE_WIDTH } from '../types';

/**
 * Draws children on a fixed 1200x1920 sheet and scales it to fit its parent, so the
 * phone preview and the tablet are the same page at different sizes.
 */
export function Page({ children, className = '' }: { children: ReactNode; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / PAGE_WIDTH, el.clientHeight / PAGE_HEIGHT) || 1);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={host} className="dp-host">
      <div
        className={`dp-page ${className}`}
        style={{ width: PAGE_WIDTH, height: PAGE_HEIGHT, transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  );
}
