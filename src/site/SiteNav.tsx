import { useEffect, useState } from 'react';
import { ArrowDownToLine, UserRound } from 'lucide-react';
import { PortalLanguage, usePortalLocale } from '../PortalLocale';
import { PortalThemeToggle } from '../PortalTheme';
import './site.css';

type Account = { name: string; email: string } | null;
type Props = {
  page: 'home' | 'plans' | 'updates' | 'other';
  account?: Account;
  /** The home page opens dialogs in place; other pages link to it. */
  onAccount?: () => void;
  onDownload?: () => void;
};

const sections = ['how', 'chat', 'plans'] as const;

/** One bar for every public page: the same words in the same place. */
export default function SiteNav({ page, account, onAccount, onDownload }: Props) {
  const { locale } = usePortalLocale();
  const say = (vi: string, en: string) => (locale === 'vi' ? vi : en);
  const [section, setSection] = useState('');

  useEffect(() => {
    if (page !== 'home') return;
    let frame = 0;
    const read = () => {
      frame = 0;
      let current = '';
      for (const id of sections) {
        const box = document.getElementById(id)?.getBoundingClientRect();
        if (box && box.top < innerHeight * 0.5 && box.bottom > innerHeight * 0.3) current = id;
      }
      setSection(current);
    };
    const queue = () => (frame ||= requestAnimationFrame(read));
    read();
    addEventListener('scroll', queue, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', queue);
    };
  }, [page]);

  const links = [
    { id: 'how', href: '/#how', text: say('Cách hoạt động', 'How it works') },
    { id: 'chat', href: '/#chat', text: say('Trò chuyện', 'Chat') },
    { id: 'plans', href: page === 'home' ? '/#plans' : '/billing', text: say('Các gói', 'Plans') },
    { id: 'updates', href: '/updates', text: say('Cập nhật', 'Updates') },
  ];
  const current = page === 'home' ? section : page;
  const name = account?.name || account?.email || '';

  return (
    <header className="kv-nav">
      <a
        className="kv-logo"
        href="/"
        aria-label={say('Kivuno, về trang đầu', 'Kivuno, home')}
        onClick={(event) => {
          if (page !== 'home' || event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          history.replaceState(history.state, '', location.pathname + location.search);
          scrollTo({ top: 0 });
        }}
      >
        <img src="/kivuno.svg" alt="" width="28" height="28" />
      </a>
      <nav aria-label={say('Trang', 'Pages')}>
        {links.map((link) => (
          <a
            key={link.id}
            href={link.href}
            aria-current={current === link.id ? (page === 'home' ? 'true' : 'page') : undefined}
          >
            {link.text}
          </a>
        ))}
      </nav>
      <div className="kv-nav-tools">
        <PortalThemeToggle />
        <PortalLanguage />
        {onAccount ? (
          <button
            type="button"
            className="kv-nav-account"
            onClick={onAccount}
            title={account?.email}
            aria-label={account ? `${say('Tài khoản', 'Account')} ${name}` : undefined}
          >
            {account ? (
              <>
                <UserRound size={18} aria-hidden="true" />
                <span>{name}</span>
              </>
            ) : (
              say('Đăng nhập', 'Sign in')
            )}
          </button>
        ) : (
          account !== undefined && (
            <a className="kv-nav-account" href={account ? '/billing' : '/?login=1'}>
              {account && <UserRound size={18} aria-hidden="true" />}
              <span>{account ? name : say('Đăng nhập', 'Sign in')}</span>
            </a>
          )
        )}
        {onDownload ? (
          <button type="button" className="kv-nav-download" onClick={onDownload}>
            <ArrowDownToLine size={18} aria-hidden="true" />
            <span>{say('Tải xuống', 'Download')}</span>
          </button>
        ) : (
          <a className="kv-nav-download" href="/?download=1">
            <ArrowDownToLine size={18} aria-hidden="true" />
            <span>{say('Tải xuống', 'Download')}</span>
          </a>
        )}
      </div>
    </header>
  );
}
