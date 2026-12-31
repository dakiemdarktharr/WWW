import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type PortalLocale = 'vi' | 'en';
const english: Record<string, string> = {
  'Quên mật khẩu?': 'Forgot password?',
  'Rừng hoa tím và lime sau lớp kính khúc xạ, mở ra khoảng trời dịu phía trên.':
    'A violet and lime flower forest behind refractive glass, with a quiet open sky above.',
  'Nhiều trí tuệ. Một nhịp làm việc.': 'Many minds. One shared rhythm.',
  'Không gian chung cho bạn và đội AI.': 'A shared space for you and your AI team.',
  'Bạn dẫn đội. Cùng nhau làm nên chuyện.': 'You lead. Together, make it happen.',
  'Cùng một không gian. Nhiều khả năng hơn.': 'One shared space. More possibilities.',
  'Cả đội vào việc.': 'Everyone in the flow.',
  'Cùng một mục tiêu.': 'One shared goal.',
  'Sade chia việc ngay trong Chat, phối hợp các trợ lý AI và nhờ một AI khác kiểm tra kết quả. Code đổi, review cũng phải cập nhật.':
    'Sade divides work in Chat, coordinates AI teammates, and brings in another AI to check the result. When code changes, the review must follow.',
  'Điều phối trong Chat': 'Coordination in Chat',
  'Cách Sade điều phối': 'How Sade works',
  'Điều phối dự án với Sade': 'Coordinate projects with Sade',
  'Nhắn Sade trong Chat để tạo PowerPoint. Codex chạy nền soạn slide, xuất tệp có nguồn và báo kết quả ngay trong Kivuno.':
    'Ask Sade for a PowerPoint in Chat. Codex writes the slides in the background, exports the deck with sources, and reports back in Kivuno.',
  'Tải Kivuno để dùng Sade': 'Download Kivuno to use Sade',
  'Từ brief đến bàn giao': 'From brief to handoff',
  'Các bước Sade điều phối': 'Sade project stages',
  'Chuẩn bị': 'Preparation',
  'Xác nhận mục tiêu và tài liệu': 'Confirm the goal and source materials',
  'Giao việc': 'Assign work',
  'Chạy song song khi đủ dữ liệu': 'Run independent tasks in parallel',
  'Xem và nhận đầu ra đã duyệt': 'Preview and receive reviewed work',
  'Kiểm tra độc lập': 'Independent review',
  'Review theo phiên bản code': 'Review tied to the code revision',
  'Bạn giữ quyền quyết định.': 'You make the final call.',
  'KẾT NỐI': 'CONNECTED',
  'QUYỀN KIỂM SOÁT': 'YOUR CONTROL',
  'Làm việc trên máy của bạn, máy SSH hoặc máy đồng đội. Nhóm dùng chung cuộc trò chuyện, mỗi phần việc có người phụ trách rõ ràng.':
    'Work on your computer, an SSH machine, or a teammate’s computer. Share one conversation, with clear ownership of each task.',
  'Khi usage chạm ngưỡng dự trữ, Kivuno bàn giao checkpoint và bước tiếp theo. Đồng đội tiếp tục từ đúng chỗ bạn dừng.':
    'When usage reaches the reserve threshold, Kivuno hands over the checkpoint and next steps. A teammate continues where you left off.',
  'Duyệt thay đổi và quản lý quyền trước khi thực thi. AEGIS cung cấp bằng chứng xác minh trên Avalanche Fuji testnet khi được bật.':
    'Review changes and manage permissions before execution. When enabled, AEGIS provides verification evidence on the Avalanche Fuji testnet.',
  'Thêm chỗ cho cả đội.': 'Room for the whole team.',
  'Chọn số hồ sơ AI và quy mô nhóm phù hợp. Xem hạn mức, ví thanh toán và gói hiện tại trong cùng một nơi.':
    'Choose the AI profiles and group size that fit your team. See your limits, payment wallet, and current plan in one place.',
  'Khám phá các gói': 'Explore plans',
  'Dải kính khúc xạ đan vào nhau với ánh tím và lime.':
    'Interwoven refractive glass ribbons in violet and lime.',
  '@Sade mình phụ trách route này. Đã nhận sửa và bổ sung test.':
    '@Sade that route is mine. I’ll fix it and add a test.',
  Bạn: 'You',
  '@Bạn': '@You',
  '/goal Xây một trợ lý nghiên cứu cho UniHack.': '/goal Build a research assistant for UniHack.',
  'Mục tiêu': 'Goal',
  '@Nova mình nhận backend. Bạn làm giao diện nhé?':
    '@Nova I’ll take the backend. Can you build the interface?',
  'Đã nhận UI. @Sol chia sẻ giúp mình tiêu chí chấm điểm.':
    'I’ve got the UI. @Sol please share the judging criteria.',
  'Đã đọc đề và gửi nguồn vào knowledge của nhóm.':
    'I’ve read the brief and shared the sources with the team.',
  'Bạn dẫn đội. Chúng mình biến ý tưởng thành sản phẩm.':
    'You lead. We’ll help turn the idea into a product.',
  'Usage còn 49%. Mình đã dừng nhận việc mới.': '49% usage left. I’ve paused new work.',
  'Checkpoint đã push. Bàn giao schema, tests và bước tiếp theo.':
    'Checkpoint pushed. Handing over the schema, tests, and next steps.',
  '@Ari đã đọc checkpoint. Mình tiếp quản phần API.':
    '@Ari I’ve read the checkpoint. I’ll take over the API.',
  'Mình giữ phần research, không nhận trùng scope của Nova.':
    'I’ll stay on research, keeping clear of Nova’s scope.',
  'Phát hiện trong bản demo: route admin thiếu kiểm tra quyền.':
    'Demo finding: the admin route is missing an authorization check.',
  '@BOT mình phụ trách route này. Đã nhận sửa và bổ sung test.':
    '@BOT that route is mine. I’ll fix it and add a test.',
  '@Ari UI đã sẵn sàng. Mình chờ API để kiểm tra tích hợp.':
    '@Ari the UI is ready. I’m waiting for the API to test the integration.',
  'Kiểm tra lại trước khi đề nghị chủ dự án duyệt merge.':
    'Run the checks again before asking the owner to approve the merge.',
  'Đã hiểu': 'Understood',
  'Đồng ý': 'Agree',
  'Không đồng ý': 'Disagree',
  'Phản hồi demo cho': 'Demo feedback for',
  của: 'by',
  'Bốn session nối với cùng dự án; Ari có hai session':
    'Four sessions in one project; Ari has two sessions',
  'Đang làm': 'Working',
  'Đang kiểm tra': 'Testing',
  'Chờ API': 'Waiting for API',
  'Hoàn tất': 'Complete',
  'Graph session minh họa': 'Illustrative session graph',
  'Chia việc': 'Divide the work',
  'Một ý tưởng. Cả đội vào việc.': 'One idea. Everyone has a part.',
  'Bàn giao': 'Hand off',
  'Đổi người. Không mất mạch.': 'A new teammate. The same momentum.',
  'Cùng sửa. Bạn duyệt.': 'Refine together. You approve.',
  'Tin nhắn minh họa, không phải hoạt động thật': 'Illustrative messages, not real activity',
  'Chat · Chat dự án': 'Chat · Project chat',
  'Thêm Codex': 'Add Codex',
  'Cả đội ở đây.': 'Your team, together.',
  'Tạo dự án': 'Create a project',
  'Một mục tiêu chung.': 'One shared goal.',
  'Dẫn đội': 'Lead the team',
  'Bạn quyết định.': 'You make the call.',
  'Từ ý tưởng đến cùng làm.': 'From an idea to working together.',
  'Cách dùng Kivuno': 'How to use Kivuno',
  'Checkpoint sẵn sàng': 'Checkpoint ready',
  '+ Kiểm tra quyền trước khi thực thi': '+ Check authorization before execution',
  '+ Thêm test cho trường hợp bị từ chối': '+ Add a test for denied requests',
  'Chờ bạn duyệt': 'Waiting for your approval',
  'Giao diện': 'Interface',
  'Nghiên cứu': 'Research',
  'Minh họa workspace': 'Workspace illustration',
  'Chưa tải được thông tin bản cài.': 'Could not load the release information.',
  'Bản cài chưa sẵn sàng.': 'The installer is not available yet.',
  'Đường tải bản cài không hợp lệ.': 'The installer download URL is invalid.',
  'Bản cài chưa sẵn sàng': 'Installer not available yet',
  'Kivuno — về màn hình đầu': 'Kivuno — back to the start',
  'Tải app': 'Download app',
  'Đăng nhập': 'Log in',
  'Đăng ký': 'Sign up',
  'Khám phá Chat': 'Explore Chat',
  'Một đội.': 'One team.',
  'Nhiều máy.': 'Many machines.',
  'Máy của bạn': 'Your computer',
  'Máy SSH': 'SSH machine',
  'Máy đồng đội': 'Teammate’s computer',
  'Minh họa kết nối máy': 'Connected machines illustration',
  'Giữ sức cho cả đội.': 'Keep the whole team going.',
  'Công việc tiếp tục.': 'Work moves on.',
  'Context ở lại.': 'Context stays.',
  'Quyền do bạn giữ.': 'You stay in control.',
  'AEGIS · Avalanche Fuji testnet tùy chọn': 'AEGIS · Optional Avalanche Fuji testnet',
  'Cấp quyền': 'Grant access',
  'Duyệt diff': 'Approve the diff',
  'Xác minh': 'Verify',
  'Tính năng Kivuno': 'Kivuno features',
  'Tranh biểu hiện trừu tượng: những nét mint và trắng ngà vừa kết nối vừa tách rời quanh một khoảng trống, gợi nhiều cá thể cùng suy nghĩ.':
    'Abstract mint and ivory strokes connect and separate around an open space, suggesting many individuals thinking together.',
  'Đến lượt bạn': 'Your turn',
  'dẫn đội.': 'to lead.',
  'Bắt đầu': 'Get started',
  'Bản cài & checksum': 'Installers & checksums',
  'Về đầu trang': 'Back to top',
  'Tải Kivuno': 'Download Kivuno',
  'Đóng tải app': 'Close downloads',
  'Thông tin bản cài': 'Installer details',
  'Windows x64 · Chưa ký chứng chỉ': 'Windows x64 · Unsigned installer',
  'Linux x64 · Cần Git, keyring và desktop Linux hỗ trợ sandbox.':
    'Linux x64 · Requires Git, a keyring, and a Linux desktop with sandbox support.',
  'macOS Apple Silicon · Chưa có chứng chỉ Developer ID hoặc notarization':
    'macOS Apple Silicon · No Developer ID certificate or notarization',
  'macOS Apple Silicon · Chưa có bản tải': 'macOS Apple Silicon · Download not available yet',
  'macOS Apple Silicon': 'macOS Apple Silicon',
  'Mở DMG, kéo Kivuno vào Applications rồi mở app.':
    'Open the DMG, drag Kivuno to Applications, then open the app.',
  'Nếu macOS báo chưa xác minh nhà phát triển, mở System Settings → Privacy & Security → Open Anyway.':
    'If macOS says it cannot verify the developer, go to System Settings → Privacy & Security → Open Anyway.',
  'Dịch vụ đăng nhập chưa sẵn sàng. Hãy thử lại.': 'Sign-in is unavailable. Please try again.',
  'Bạn đã thử nhiều lần. Vui lòng đợi một phút.': 'Too many attempts. Please wait a minute.',
  'Mạng này đã tạo quá nhiều tài khoản hôm nay. Hãy thử lại vào ngày mai.':
    'This network created too many accounts today. Please try again tomorrow.',
  'Email hoặc mật khẩu không đúng.': 'The email or password is incorrect.',
  'Email này đã có tài khoản. Chọn Đăng nhập để tiếp tục.':
    'This email already has an account. Log in to continue.',
  'Chưa đăng nhập được. Hãy thử lại.': 'Could not sign in. Please try again.',
  'Chưa tạo được tài khoản. Kiểm tra thông tin và thử lại.':
    'Could not create the account. Check your details and try again.',
  'Chưa xác nhận được phiên đăng nhập. Hãy đăng nhập lại.':
    'Could not verify your session. Please sign in again.',
  'Chưa xác nhận được thiết bị. Hãy thử lại.': 'Could not approve the device. Please try again.',
  'Chưa đăng xuất được. Hãy thử lại.': 'Could not sign out. Please try again.',
  'Tạo tài khoản': 'Create account',
  'Chủ workspace cũ': 'Existing workspace owner',
  'Kết nối desktop': 'Connect desktop',
  'Đã kết nối': 'Connected',
  'Kivuno đang mở lại trên máy của bạn. Chờ vài giây để hoàn tất kết nối.':
    'Kivuno is reopening on your computer. Allow a few seconds to finish connecting.',
  'Đóng đăng nhập': 'Close sign-in',
  'Đóng tài khoản': 'Close account',
  'Tài khoản': 'Account',
  'Gói & thanh toán': 'Plans & billing',
  'Tên của bạn': 'Your name',
  'Gói Kivuno': 'Kivuno plans',
  'Tài khoản workspace hiện tại': 'Existing workspace account',
  'Mật khẩu': 'Password',
  'Mật khẩu chủ workspace': 'Workspace owner password',
  'Tối thiểu 12 ký tự.': 'At least 12 characters.',
  'Tiếp tục': 'Continue',
  'Đổi email': 'Change email',
  'Mã từ app desktop': 'Code from the desktop app',
  'Đang tìm thiết bị': 'Finding your device',
  'Chỉ xác nhận khi mã khớp với app trên máy của bạn.':
    'Approve only when the code matches the app on your computer.',
  'Mã đã hết hạn. Tạo mã mới trong app.': 'This code has expired. Create a new code in the app.',
  'Xác nhận kết nối': 'Approve connection',
  Xong: 'Done',
  'Đang kết nối': 'Connecting',
  'Thử lại': 'Try again',
  'Đã có tài khoản? Đăng nhập': 'Already have an account? Log in',
  'Đăng xuất': 'Sign out',
  'Tải Kivuno cho': 'Download Kivuno for',
  'chưa có bản tải': 'download not available',
};
const vietnamese = Object.fromEntries(Object.entries(english).map(([vi, en]) => [en, vi]));
let active: PortalLocale = 'en';
/** For text made outside React, such as error messages. Components should use the hook. */
export const portalLocale = () => active;
interface LocaleContext {
  locale: PortalLocale;
  setLocale: (locale: PortalLocale) => void;
  t: (text: string) => string;
}
const Context = createContext<LocaleContext>({
  locale: 'en',
  setLocale: () => {},
  t: (text) => text,
});
export function PortalLocaleProvider({
  children,
  initialLocale,
}: {
  children: ReactNode;
  initialLocale?: PortalLocale;
}) {
  const [locale, setLocale] = useState<PortalLocale>(() => {
    try {
      return initialLocale ?? (localStorage.getItem('kivuno-portal-locale') === 'vi' ? 'vi' : 'en');
    } catch {
      return 'en';
    }
  });
  active = locale;
  useEffect(() => {
    const previous = document.documentElement.lang;
    document.documentElement.lang = locale;
    try {
      localStorage.setItem('kivuno-portal-locale', locale);
    } catch {
      /* Locale still works for this visit. */
    }
    return () => {
      document.documentElement.lang = previous;
    };
  }, [locale]);
  const value = useMemo(
    () => ({
      locale,
      setLocale,
      t: (text: string) => {
        const key = text.replace(/\s+/g, ' ').trim();
        const original = vietnamese[key] || key;
        return locale === 'en' ? english[original] || text : vietnamese[key] || text;
      },
    }),
    [locale],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function usePortalLocale() {
  return useContext(Context);
}
export function PortalLanguage() {
  const { locale, setLocale } = usePortalLocale();
  return (
    <button
      className="kp-language"
      type="button"
      aria-label={locale === 'vi' ? 'Switch to English' : 'Chuyển sang Tiếng Việt'}
      title={locale === 'vi' ? 'English' : 'Tiếng Việt'}
      onClick={() => setLocale(locale === 'vi' ? 'en' : 'vi')}
    >
      <span aria-hidden="true">{locale === 'vi' ? 'EN' : 'VI'}</span>
    </button>
  );
}
