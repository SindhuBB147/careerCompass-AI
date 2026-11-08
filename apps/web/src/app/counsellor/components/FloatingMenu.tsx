'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  anchorRef: RefObject<HTMLElement>;
  open: boolean;
  onClose: () => void;
  label: string;
  /** Which edge of the anchor the menu lines up with. */
  align?: 'start' | 'end';
  children: ReactNode;
}

/**
 * A small anchored menu for the AI Counsellor (conversation ⋮ menu and the
 * response "more" menu). It is rendered with position:fixed into the page
 * root, so it is never clipped by the independently scrolling sidebar or
 * message log, and it flips above its button when there isn't room below.
 * Closes on outside click, Escape, scroll and resize.
 */
export function FloatingMenu({ anchorRef, open, onClose, label, align = 'end', children }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [container, setContainer] = useState<Element | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    // Portal into the counsellor root (not <body>) so the page's design tokens still apply.
    // The root is never transformed, so position:fixed stays relative to the viewport.
    setContainer(anchorRef.current?.closest('.cc-counsellor') ?? document.body);
  }, [open, anchorRef]);

  useLayoutEffect(() => {
    if (!open || !container) return;
    const anchor = anchorRef.current?.getBoundingClientRect();
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const gap = 6;
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    let top = anchor.bottom + gap;
    if (top + height > window.innerHeight - 8) top = Math.max(8, anchor.top - gap - height);
    let left = align === 'end' ? anchor.right - width : anchor.left;
    left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
    // Apply immediately (not only via state) so the menu is visible — and therefore focusable — right now.
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.style.visibility = 'visible';
    setPosition({ top, left });
    // Move focus into the menu when it opens (or when its content swaps, e.g. the
    // report-reason view), but never steal it back while the user is navigating inside.
    if (!menu.contains(document.activeElement)) {
      menu.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    }
  }, [open, container, anchorRef, align, children]);

  const close = useCallback((restoreFocus: boolean) => {
    onClose();
    if (restoreFocus) anchorRef.current?.focus();
  }, [onClose, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
      if (items.length === 0) return;
      e.preventDefault();
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === 'ArrowDown' ? (current + 1) % items.length : (current - 1 + items.length) % items.length;
      items[next].focus();
    };
    const onScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current?.contains(e.target as Node)) return;
      close(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, close, anchorRef]);

  if (!open || !container) return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      className="cc-menu"
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        visibility: position ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    container,
  );
}
