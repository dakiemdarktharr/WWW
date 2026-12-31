import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import type BillingPage from './Billing';
import { flushSync } from 'react-dom';
import { animate } from 'motion/mini';

// A page that has loaded once is kept here and drawn at once. React.lazy would draw an empty
// frame first, so the scroll position and focus would land on nothing.
const loaded: { Portal?: ComponentType; Updates?: ComponentType; Billing?: typeof BillingPage } =
  {};
const loadPortal = async () => {
  const page = await import('./Portal');
  loaded.Portal = page.default;
  return page;
};
const loadBilling = async () => {
  const page = await import('./Billing');
  loaded.Billing = page.default;
  return page;
};
const loadUpdates = async () => {
  const page = await import('./UpdatePatches');
  loaded.Updates = page.default;
  return page;
};
const LazyPortal = lazy(loadPortal);
const LazyBilling = lazy(loadBilling);
const LazyUpdates = lazy(loadUpdates);
const loaders: Record<string, () => Promise<unknown>> = {
  '/': loadPortal,
  '/billing': loadBilling,
  '/updates': loadUpdates,
};
/** A press starts the balloon under the pointer; the keyboard starts it from the link. */
type Origin = { x: number; y: number };

/** Lands on the part of the page the address names, or on the top. */
function settle(url: URL) {
  const target = url.hash.length > 1 && document.getElementById(url.hash.slice(1));
  if (target) target.scrollIntoView({ behavior: 'instant' });
  else window.scrollTo({ top: 0, behavior: 'instant' });
}

async function waitForVisuals(finished: Promise<unknown>) {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      finished.then(() => true),
      new Promise<boolean>((resolve) => {
        deadline = setTimeout(() => resolve(false), 1500);
      }),
    ]);
  } finally {
    clearTimeout(deadline);
  }
}

// A balloon swells from the link until it covers the page, the page changes underneath it,
// and then the balloon lets its air out and shrinks away.
// Keep ordinary anchors so downloads, new tabs and browser history still work.
export default function PublicRouter() {
  const [route, setRoute] = useState(() => location.pathname + location.search);
  const busy = useRef(false);
  const pending = useRef<{ url: URL; push: boolean; from?: Origin } | null>(null);
  const current = useRef(route);

  useEffect(() => {
    let disposed = false;
    let overlay: HTMLDivElement | null = null;
    const controls: ReturnType<typeof animate>[] = [];
    function clearOverlay() {
      controls.forEach((animation) => animation.cancel());
      controls.length = 0;
      overlay?.remove();
      overlay = null;
    }
    async function navigate(url: URL, push: boolean, from?: Origin) {
      if (busy.current) {
        pending.current = { url, push, from };
        return;
      }
      if (url.pathname + url.search === current.current) return;
      busy.current = true;
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const preload = (loaders[url.pathname] ?? loadPortal)();
      // Start fetching the next page while the balloon fills; never show a blank page.
      let loadDeadline: ReturnType<typeof setTimeout> | undefined;
      const arrived = Promise.race([
        preload.then(
          () => true,
          () => false,
        ),
        new Promise<boolean>((resolve) => {
          loadDeadline = setTimeout(() => resolve(false), 12000);
        }),
      ]);
      const previousFocus = document.activeElement;
      try {
        if (push && !reduced) {
          const { x, y } = from ?? { x: innerWidth / 2, y: 0 };
          const reach = Math.max(
            Math.hypot(x, y),
            Math.hypot(innerWidth - x, y),
            Math.hypot(x, innerHeight - y),
            Math.hypot(innerWidth - x, innerHeight - y),
          );
          overlay = document.createElement('div');
          overlay.className = 'kv-balloon';
          overlay.setAttribute('aria-hidden', 'true');
          overlay.setAttribute('popover', 'manual');
          const size = reach * 2.16;
          Object.assign(overlay.style, {
            width: `${size}px`,
            height: `${size}px`,
            left: `${x - size / 2}px`,
            top: `${y - size / 2}px`,
          });
          document.body.append(overlay);
          if (typeof overlay.showPopover === 'function') overlay.showPopover();
          const fill = animate(
            overlay,
            { transform: ['scale(0)', 'scale(1)'] },
            { duration: 0.56, ease: [0.6, 0, 0.2, 1] },
          );
          controls.push(fill);
          const covered = await waitForVisuals(fill.finished);
          if (!covered) clearOverlay();
        }
        if (!(await arrived)) {
          location.assign(url.href);
          return;
        }
        if (disposed) return;
        // Back was pressed while this page loaded: the address bar has already moved on.
        if (push && pending.current && !pending.current.push) return;
        if (push) history.pushState(null, '', url.pathname + url.search + url.hash);
        current.current = url.pathname + url.search;
        flushSync(() => setRoute(current.current));
        settle(url);
        // Let the preloaded page and theme commit before uncovering it.
        await waitForVisuals(
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        );
        if (disposed) return;
        const heading =
          document.querySelector<HTMLElement>('[role="dialog"] h2') ||
          document.querySelector<HTMLElement>('h1');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        } else if (previousFocus instanceof HTMLElement) previousFocus.blur();
        if (overlay) {
          const empty = animate(
            overlay,
            { transform: ['scale(1)', 'scale(0)'] },
            { duration: 0.62, ease: [0.7, 0, 0.3, 1] },
          );
          controls.push(empty);
          await waitForVisuals(empty.finished);
        }
      } catch {
        // A failed animation should never leave an opaque page or break a link.
        if (!disposed) location.assign(url.href);
      } finally {
        clearTimeout(loadDeadline);
        clearOverlay();
        busy.current = false;
        const next = pending.current;
        pending.current = null;
        if (next && !disposed) void navigate(next.url, next.push, next.from);
      }
    }
    function clicked(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as Element)?.closest?.('a[href]');
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.hasAttribute('download') ||
        (anchor.target && anchor.target !== '_self')
      )
        return;
      const url = new URL(anchor.href);
      if (url.origin !== location.origin || !(url.pathname in loaders)) return;
      if (url.pathname + url.search === current.current) return;
      event.preventDefault();
      const box = anchor.getBoundingClientRect();
      void navigate(
        url,
        true,
        event.detail
          ? { x: event.clientX, y: event.clientY }
          : { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      );
    }
    const popped = () => {
      void navigate(new URL(location.href), false);
    };
    document.addEventListener('click', clicked);
    window.addEventListener('popstate', popped);
    return () => {
      disposed = true;
      clearOverlay();
      document.removeEventListener('click', clicked);
      window.removeEventListener('popstate', popped);
    };
  }, []);

  const url = new URL(route, location.origin);
  const Portal = loaded.Portal ?? LazyPortal;
  const Billing = loaded.Billing ?? LazyBilling;
  const Updates = loaded.Updates ?? LazyUpdates;
  return (
    <Suspense fallback={null}>
      {url.pathname === '/billing' ? (
        <Billing
          key={route}
          rail={
            import.meta.env.DEV &&
            import.meta.env.KIVUNO_BANK_DEMO &&
            url.searchParams.get('demo') !== 'fuji'
              ? 'bank'
              : 'fuji'
          }
        />
      ) : url.pathname === '/updates' ? (
        <Updates key={route} />
      ) : (
        <Portal key={route} />
      )}
    </Suspense>
  );
}
