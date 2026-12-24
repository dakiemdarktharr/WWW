import { useEffect, useState } from 'react';

const key = 'kivuno-opened';
const seen = () => {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
};

/** The first visit waits for the 3D while the K mark is pumped up. Later pages open directly. */
export function useOpening(ready: boolean) {
  const [open, setOpen] = useState(seen);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (open) return;
    const least = setTimeout(() => setWaited(true), 2000);
    const most = setTimeout(() => setOpen(true), 4500);
    return () => {
      clearTimeout(least);
      clearTimeout(most);
    };
  }, [open]);
  useEffect(() => {
    if (ready && waited) setOpen(true);
  }, [ready, waited]);
  useEffect(() => {
    if (!open) return;
    try {
      sessionStorage.setItem(key, '1');
    } catch {
      // It simply plays again next time.
    }
  }, [open]);
  return open;
}

export function Loader({ open, label }: { open: boolean; label: string }) {
  const [gone, setGone] = useState(open);
  useEffect(() => {
    if (!open || gone) return;
    const timer = setTimeout(() => setGone(true), 700);
    return () => clearTimeout(timer);
  }, [open, gone]);
  if (gone) return null;
  return (
    <div className={`kv-loader${open ? ' is-open' : ''}`} role="status" aria-label={label}>
      <img src="/kivuno.svg" alt="" width="132" height="132" />
    </div>
  );
}
