import PasswordRecovery from './PasswordRecovery';
import { PortalLocaleProvider, usePortalLocale } from './PortalLocale';
import { PortalThemeProvider } from './PortalTheme';
import SiteNav from './site/SiteNav';
import './billing.css';

function RecoveryContent() {
  const { locale } = usePortalLocale();
  return (
    <main className="kv-site kv-page recovery-page">
      <SiteNav page="other" account={null} />
      <section className="billing-panel recovery-page-panel">
        <PasswordRecovery reset={location.pathname === '/reset-password'} />
      </section>
    </main>
  );
}

export default function PasswordRecoveryPage() {
  return (
    <PortalLocaleProvider>
      <PortalThemeProvider>
        <RecoveryContent />
      </PortalThemeProvider>
    </PortalLocaleProvider>
  );
}
