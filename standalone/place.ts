declare const KIVUNO_SITE: string;

/** The page address lives after the # because a file on disk has only one path. */
const file = location.href.split('#')[0];
const read = () => new URL(location.hash.slice(1) || '/', KIVUNO_SITE);
const write = (method: 'pushState' | 'replaceState', to?: string | URL | null) => {
  const url = new URL(to ?? '', read());
  history[method](null, '', `${file}#${url.pathname}${url.search}${url.hash}`);
};

export const place = {
  get href() {
    return read().href;
  },
  get origin() {
    return read().origin;
  },
  get pathname() {
    return read().pathname;
  },
  get search() {
    return read().search;
  },
  get hash() {
    return read().hash;
  },
  hostname: 'kivuno.vercel.app',
  pushState: (_state: unknown, _title: string, to?: string | URL | null) => write('pushState', to),
  replaceState: (_state: unknown, _title: string, to?: string | URL | null) =>
    write('replaceState', to),
  assign(to: string) {
    write('pushState', to);
    dispatchEvent(new Event('kivuno-open'));
  },
  replace(to: string) {
    write('replaceState', to);
    dispatchEvent(new Event('kivuno-open'));
  },
};
Object.assign(globalThis, { kivunoPlace: place });
