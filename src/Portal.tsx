import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import { ArrowDownToLine, X } from 'lucide-react';
import PortalAuth from './PortalAuth';
import { ensureAccountWallet } from './embedded-wallet';
import PortalGroupChat from './PortalGroupChat';
import { PlanBanners } from './PlanBanners';
import PuffyTitle from './PuffyTitle';
import FooterGlass from './FooterGlass';
import { PortalThemeProvider } from './PortalTheme';
import { PortalLocaleProvider, usePortalLocale } from './PortalLocale';
import SiteNav from './site/SiteNav';
import SiteFooter from './site/SiteFooter';
import Story from './site/Story';
import { Loader, useOpening } from './site/Loader';

type Platform = 'windows' | 'linux' | 'macos';
interface Download {
  version?: string;
  available: boolean;
  url?: string;
  sha256?: string;
  size?: number;
  platform?: string;
  signed?: boolean;
  notarized?: boolean;
}
interface Release extends Download {
  version: string;
  platforms?: { windows?: Download; linux?: Download; macos?: Download };
}
const platformNames: Record<Platform, string> = {
  windows: 'Windows',
  linux: 'Linux',
  macos: 'macOS',
};
const initialCode = new URLSearchParams(location.search).get('activate') || '';
const spring = { type: 'spring' as const, stiffness: 420, damping: 30 };
const ownPlatform: Platform = /Mac|iPhone|iPad/.test(navigator.userAgent)
  ? 'macos'
  : /Linux|Android/.test(navigator.userAgent)
    ? 'linux'
    : 'windows';

function PortalContent() {
  const { t, locale } = usePortalLocale();
  const [release, setRelease] = useState<Release | null>(null);
  const [releaseError, setReleaseError] = useState('');
  const [account, setAccount] = useState<{ name: string; email: string } | null>(null);
  const [accountChecked, setAccountChecked] = useState(false);
  const [activationCode, setActivationCode] = useState(initialCode);
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'account' | null>(
    initialCode || new URLSearchParams(location.search).has('login') ? 'login' : null,
  );
  function closeAuth() {
    setAuthMode(null);
    setActivationCode('');
    const url = new URL(location.href);
    url.searchParams.delete('login');
    url.searchParams.delete('activate');
    history.replaceState(history.state, '', url);
  }
  const [downloadsOpen, setDownloadsOpen] = useState(() =>
    new URLSearchParams(location.search).has('download'),
  );
  useEffect(() => {
    // The dialog owns session checks while open; refresh the header when it closes.
    if (authMode) return;
    const controller = new AbortController();
    async function refreshAccount() {
      try {
        const response = await fetch('/api/auth/get-session', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const session = await response.json();
        if (!controller.signal.aborted) {
          const user = session?.user;
          setAccount(
            user && typeof user.name === 'string' && typeof user.email === 'string' ? user : null,
          );
          if (typeof user?.id === 'string') await ensureAccountWallet(user.id, user.email);
        }
      } catch {
        // Preserve the current account during temporary network failures.
      } finally {
        if (!controller.signal.aborted) setAccountChecked(true);
      }
    }
    void refreshAccount();
    window.addEventListener('focus', refreshAccount);
    window.addEventListener('pageshow', refreshAccount);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refreshAccount);
      window.removeEventListener('pageshow', refreshAccount);
    };
  }, [authMode]);
  const reduced = useReducedMotion();
  const [ready, setReady] = useState({ title: false, track: false });
  const open = useOpening(ready.title && ready.track);
  const downloadDialog = useRef<HTMLDivElement>(null);
  // On a computer the glass is prepared behind the loader; phones fetch it on the way down.
  const [footerNear, setFooterNear] = useState(() => matchMedia('(min-width: 900px)').matches);
  const footer = useRef<HTMLElement>(null);
  const say = (vi: string, en: string) => (locale === 'vi' ? vi : en);
  useEffect(() => {
    if (!footer.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setFooterNear(true);
        observer.disconnect();
      },
      { rootMargin: '900px 0px' },
    );
    observer.observe(footer.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/desktop/release', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(t('Chưa tải được thông tin bản cài.'));
        const value = (await response.json()) as Release;
        if (typeof value.version !== 'string' || typeof value.available !== 'boolean')
          throw new Error(t('Bản cài chưa sẵn sàng.'));
        const downloads: [Platform | null, Download | Release][] = [[null, value]];
        for (const [platform, item] of Object.entries(value.platforms || {}))
          downloads.push([platform as Platform, item as Download]);
        for (const [platform, item] of downloads) {
          if (!item?.url) continue;
          const url = new URL(item.url, location.origin);
          if (
            url.username ||
            url.password ||
            (url.origin !== location.origin &&
              (platform !== 'macos' || url.protocol !== 'https:' || url.search || url.hash))
          )
            throw new Error(t('Đường tải bản cài không hợp lệ.'));
        }
        setRelease(value);
      })
      .catch((error) => {
        if (error.name !== 'AbortError') setReleaseError(error.message);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!downloadsOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    downloadDialog.current?.querySelector<HTMLElement>('button')?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDownloadsOpen(false);
      if (event.key !== 'Tab') return;
      const items = [
        ...(downloadDialog.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled),a[href],summary',
        ) || []),
      ];
      const first = items[0],
        last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', keydown);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('keydown', keydown);
      previous?.focus();
    };
  }, [downloadsOpen]);
  const download = (platform: Platform) =>
    release?.platforms?.[platform] || (platform === 'windows' ? release : null);
  const others = (['windows', 'macos', 'linux'] as Platform[]).filter((p) => p !== ownPlatform);
  function downloadLink(platform: Platform, main = false) {
    const item = download(platform);
    const name = platformNames[platform];
    const text = main ? say(`Tải cho ${name}`, `Download for ${name}`) : name;
    const className = main ? 'kv-button lime' : 'kv-text-link';
    return item?.available && item.url ? (
      <a
        key={platform}
        className={className}
        href={item.url}
        aria-label={`${t('Tải Kivuno cho')} ${name}`}
      >
        {main && <ArrowDownToLine size={20} aria-hidden="true" />}
        {text}
      </a>
    ) : (
      <button
        key={platform}
        type="button"
        className={className}
        onClick={() => setDownloadsOpen(true)}
        aria-label={`${t('Tải Kivuno cho')} ${name}`}
      >
        {main && <ArrowDownToLine size={20} aria-hidden="true" />}
        {text}
      </button>
    );
  }
  return (
    <MotionConfig reducedMotion="user">
      <div className="kv-site">
        <div inert={!open || !!authMode || downloadsOpen}>
          <SiteNav
            page="home"
            account={accountChecked ? account : undefined}
            onAccount={() => setAuthMode(account ? 'account' : 'login')}
            onDownload={() => setDownloadsOpen(true)}
          />
          <main>
            <Story
              onReady={() => setReady((value) => ({ ...value, track: true }))}
              hero={
                <>
                  <div className="kv-hero-copy">
                    <h1 id="home-title" tabIndex={-1}>
                      {say(
                        'Các AI lập trình, cùng một đội.',
                        'Your AI coding agents, working as one team.',
                      )}
                    </h1>
                    <div className="kv-downloads">
                      {downloadLink(ownPlatform, true)}
                      <span>{others.map((platform) => downloadLink(platform))}</span>
                    </div>
                    {releaseError && (
                      <p className="kv-error" role="status">
                        {t(releaseError)}
                      </p>
                    )}
                  </div>
                  <PuffyTitle onSettled={() => setReady((value) => ({ ...value, title: true }))} />
                </>
              }
            />
            <PortalGroupChat />
            <section className="kv-plans" id="plans" aria-labelledby="plans-title">
              <h2 id="plans-title">
                {say(
                  'Miễn phí khi bắt đầu. Nâng gói khi đội lớn hơn.',
                  'Start free. Upgrade when the team grows.',
                )}
              </h2>
              <PlanBanners locale={locale} />
            </section>
          </main>
          <footer className="kv-finale" ref={footer}>
            {footerNear && (
              <img
                className="kv-finale-art"
                src="/art/kivuno-flower-collage.webp"
                alt=""
                decoding="async"
                width="3200"
                height="1800"
              />
            )}
            {footerNear && <FooterGlass />}
            <div className="kv-finale-copy">
              <h2>{say('Đến lượt bạn dẫn đội.', 'Your turn to lead.')}</h2>
              {downloadLink(ownPlatform, true)}
            </div>
            <SiteFooter version={release?.version} onDownloads={() => setDownloadsOpen(true)} />
          </footer>
        </div>
        <Loader open={open} label={say('Đang mở Kivuno', 'Opening Kivuno')} />
        <AnimatePresence>
          {authMode && (
            <PortalAuth
              key="auth"
              mode={authMode}
              activationCode={activationCode}
              onClose={closeAuth}
              onSignedIn={(user) => {
                setAccount(user);
                setAccountChecked(true);
              }}
              onSignedOut={() => setAccount(null)}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>
          {downloadsOpen && (
            <motion.div
              className="kv-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={(event) => {
                if (event.target === event.currentTarget) setDownloadsOpen(false);
              }}
            >
              <motion.div
                ref={downloadDialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="download-title"
                className="kv-dialog"
                initial={{ y: reduced ? 0 : 24, scale: reduced ? 1 : 0.94 }}
                animate={{ y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={spring}
              >
                <div className="kv-dialog-head">
                  <h2 id="download-title">{t('Tải Kivuno')}</h2>
                  <button
                    type="button"
                    className="kv-round"
                    aria-label={t('Đóng tải app')}
                    onClick={() => setDownloadsOpen(false)}
                  >
                    <X size={20} aria-hidden="true" />
                  </button>
                </div>
                <div className="kv-installers">
                  {([ownPlatform, ...others] as Platform[]).map((platform) => {
                    const item = download(platform);
                    const name =
                      platform === 'macos' ? t('macOS Apple Silicon') : platformNames[platform];
                    return item?.available && item.url ? (
                      <a
                        key={platform}
                        className="kv-button"
                        href={item.url}
                        aria-label={`${t('Tải Kivuno cho')} ${platformNames[platform]}`}
                      >
                        {name}
                        <ArrowDownToLine size={20} aria-hidden="true" />
                      </a>
                    ) : (
                      <button key={platform} className="kv-button" disabled>
                        {name}
                        <span>{t('Bản cài chưa sẵn sàng')}</span>
                      </button>
                    );
                  })}
                </div>
                <details>
                  <summary>{t('Thông tin bản cài')}</summary>
                  {download('macos')?.available && (
                    <p>
                      {t('Mở DMG, kéo Kivuno vào Applications rồi mở app.')}{' '}
                      {!download('macos')?.notarized &&
                        t(
                          'Nếu macOS báo chưa xác minh nhà phát triển, mở System Settings → Privacy & Security → Open Anyway.',
                        )}
                    </p>
                  )}
                  <p>{t('Windows x64 · Chưa ký chứng chỉ')}</p>
                  <p>{t('Linux x64 · Cần Git, keyring và desktop Linux hỗ trợ sandbox.')}</p>
                  <p>
                    {t(
                      download('macos')?.available
                        ? 'macOS Apple Silicon · Chưa có chứng chỉ Developer ID hoặc notarization'
                        : 'macOS Apple Silicon · Chưa có bản tải',
                    )}
                  </p>
                  {(['windows', 'linux', 'macos'] as Platform[]).map(
                    (platform) =>
                      download(platform)?.sha256 && (
                        <div key={platform}>
                          <strong>
                            {platformNames[platform]} ·{' '}
                            {download(platform)?.version || release?.version}
                          </strong>
                          <code>{download(platform)!.sha256}</code>
                        </div>
                      ),
                  )}
                </details>
                {releaseError && (
                  <p role="alert" className="kv-error">
                    {t(releaseError)}
                  </p>
                )}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}

export default function Portal() {
  return (
    <PortalLocaleProvider>
      <PortalThemeProvider>
        <PortalContent />
      </PortalThemeProvider>
    </PortalLocaleProvider>
  );
}
