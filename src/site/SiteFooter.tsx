import { usePortalLocale } from '../PortalLocale';

export default function SiteFooter({
  version,
  onDownloads,
}: {
  version?: string;
  onDownloads?: () => void;
}) {
  const { locale } = usePortalLocale();
  const say = (vi: string, en: string) => (locale === 'vi' ? vi : en);
  return (
    <div className="kv-foot">
      <span>
        © {new Date().getFullYear()} NoSleepClub{version ? ` · Kivuno ${version}` : ''}
      </span>
      {onDownloads ? (
        <button type="button" onClick={onDownloads}>
          {say('Bản cài và checksum', 'Installers and checksums')}
        </button>
      ) : (
        <a href="/?download=1">{say('Bản cài và checksum', 'Installers and checksums')}</a>
      )}
      <a href="/claude/guide">{say('Kết nối Claude', 'Connect Claude')}</a>
      <a href="/art/photo-credits.html">{say('Nguồn ảnh', 'Photo credits')}</a>
    </div>
  );
}
