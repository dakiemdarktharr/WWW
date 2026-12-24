import './place';
import './server';
import { useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource/jetbrains-mono/400.css';
import '../src/styles.css';
import '../src/components.css';
import '../src/foundation.css';
import PublicRouter from '../src/PublicRouter';
import ClaudeConnectorGuide from '../src/ClaudeConnectorGuide';
import PasswordRecoveryPage from '../src/PasswordRecoveryPage';
import { place } from './place';

const routed = ['/', '/billing', '/updates'];
const pages: Record<string, ComponentType> = {
  '/claude/guide': ClaudeConnectorGuide,
  '/claude/privacy': ClaudeConnectorGuide,
  '/forgot-password': PasswordRecoveryPage,
};
const pageOf = (path: string) => (routed.includes(path) ? 'site' : path);

function Demo() {
  const [visit, setVisit] = useState({ page: pageOf(place.pathname), count: 0 });
  useEffect(() => {
    const open = () => {
      setVisit(({ count }) => ({ page: pageOf(place.pathname), count: count + 1 }));
      if (place.hash.length < 2) scrollTo({ top: 0, behavior: 'instant' });
      else
        requestAnimationFrame(() =>
          setTimeout(() => document.getElementById(place.hash.slice(1))?.scrollIntoView(), 80),
        );
    };
    const moved = () =>
      setVisit((now) =>
        now.page === pageOf(place.pathname)
          ? now
          : { page: pageOf(place.pathname), count: now.count + 1 },
      );
    // Runs after the site's own link handling and opens the pages it leaves to the browser.
    const clicked = (event: MouseEvent) => {
      const link = (event.target as Element)?.closest?.('a[href]');
      if (event.defaultPrevented || !(link instanceof HTMLAnchorElement)) return;
      const url = new URL(link.href);
      if (url.origin !== place.origin || link.hasAttribute('download')) return;
      if (!(url.pathname in pages) && !routed.includes(url.pathname)) return;
      event.preventDefault();
      if (url.pathname + url.search === place.pathname + place.search) {
        place.pushState(null, '', url);
        if (url.hash.length > 1) document.getElementById(url.hash.slice(1))?.scrollIntoView();
        else scrollTo({ top: 0 });
      } else place.assign(url.href);
    };
    addEventListener('kivuno-open', open);
    addEventListener('popstate', moved);
    addEventListener('click', clicked);
    return () => {
      removeEventListener('kivuno-open', open);
      removeEventListener('popstate', moved);
      removeEventListener('click', clicked);
    };
  }, []);
  const Page = pages[visit.page] ?? PublicRouter;
  return <Page key={visit.page + visit.count} />;
}

createRoot(document.getElementById('root')!).render(<Demo />);
