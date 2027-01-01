import { portalLocale } from './PortalLocale';

/** English for the plans page. The Vietnamese text is the key. */
const english: Record<string, string> = {
  'Có nhiều yêu cầu đăng nhập từ máy này. Chờ một phút rồi tải lại trang để tiếp tục với đơn hiện tại.':
    'There were many sign-in attempts from this computer. Wait a minute, then reload to continue your order.',
  'Dịch vụ đăng nhập chưa sẵn sàng. Hãy thử lại.': 'Sign-in is not available right now. Try again.',
  'Bạn đã thử nhiều lần. Hãy đợi một phút.': 'Too many attempts. Wait a minute.',
  'Mạng này đã tạo quá nhiều tài khoản hôm nay. Hãy thử lại vào ngày mai.':
    'This network created too many accounts today. Try again tomorrow.',
  'Email hoặc mật khẩu không đúng.': 'The email or password is wrong.',
  'Chưa đăng nhập được. Kiểm tra thông tin và thử lại.':
    'Could not sign you in. Check your details and try again.',
  'Chưa xác nhận được phiên đăng nhập. Hãy đăng nhập lại.':
    'Could not confirm your session. Sign in again.',
  'Liên kết ví với tài khoản Kivuno trước khi thanh toán.':
    'Link a wallet to your Kivuno account before paying.',
  'Hợp đồng thanh toán Fuji chưa được cấu hình.': 'The Fuji payment contract is not set up.',
  'Máy chủ trả về gói khác với lựa chọn. Tạo yêu cầu mới.':
    'The server returned a different plan. Create a new request.',
  'Yêu cầu thanh toán có chain ID không đúng. Không gửi giao dịch.':
    'The payment request has the wrong chain ID. Nothing was sent.',
  'Mã yêu cầu thanh toán không đúng định dạng bytes32. Không gửi giao dịch.':
    'The payment request ID is not a valid bytes32 value. Nothing was sent.',
  'Máy chủ trả về số tiền USDC không hợp lệ. Không gửi giao dịch.':
    'The server returned an invalid USDC amount. Nothing was sent.',
  'Máy chủ trả về số USDC không đúng với gói. Không gửi giao dịch.':
    'The server returned a USDC amount that does not match the plan. Nothing was sent.',
  'Ví thanh toán khác ví đã liên kết. Không gửi giao dịch.':
    'The paying wallet is not the linked wallet. Nothing was sent.',
  'Token trong yêu cầu không khớp với token Fuji đã cấu hình.':
    'The token in the request does not match the Fuji token.',
  'Hợp đồng trong yêu cầu không khớp với cấu hình Fuji.':
    'The contract in the request does not match the Fuji contract.',
  'Yêu cầu thanh toán đã hết hạn hoặc sắp hết hạn. Tạo yêu cầu mới.':
    'The payment request has expired or is about to. Create a new one.',
  'Thời hạn yêu cầu dài hơn mức hợp đồng Fuji cho phép. Tạo yêu cầu mới.':
    'The request lasts longer than the Fuji contract allows. Create a new one.',
  'Kiểm tra gói và số tiền trước khi xác nhận.': 'Check the plan and amount before you confirm.',
  'Gói {0} hỗ trợ tối đa {1} profile đang hoạt động.':
    'The {0} plan supports up to {1} active profiles.',
  'Đã lưu lựa chọn profile. Desktop sẽ đồng bộ trạng thái khóa khi kết nối lại.':
    'Profiles saved. The desktop app updates when it reconnects.',
  'Một giao dịch đang chờ xác minh. Tải lại trang để kiểm tra.':
    'A transaction is waiting to be verified. Reload to check it.',
  'Ví liên kết đã thay đổi. Tạo yêu cầu thanh toán mới.':
    'The linked wallet has changed. Create a new payment request.',
  'Hợp đồng thanh toán Fuji hiện chưa sẵn sàng.': 'The Fuji payment contract is not ready.',
  'Đang kiểm tra số dư trên Avalanche Fuji…': 'Checking your balance on Avalanche Fuji…',
  'Mạng thanh toán không phải Avalanche Fuji.': 'The payment network is not Avalanche Fuji.',
  'Ví cần ít nhất ': 'Your wallet needs at least ',
  ' test USDC. Mở “Nạp token thử và sao lưu ví” để nhận token trên Fuji.':
    ' test USDC. Open “Get test tokens and back up” to receive some on Fuji.',
  'Ví cần test AVAX để trả phí giao dịch trên Fuji.':
    'Your wallet needs test AVAX for the Fuji network fee.',
  'Ví cũ chưa chuyển sang Fuji.': 'Your old wallet has not switched to Fuji.',
  'Mở lại ví Kivuno để tiếp tục.': 'Open your Kivuno wallet again to continue.',
  'Ví đang mở khác ví trả tiền. Mở lại ví đã liên kết.':
    'The open wallet is not the paying wallet. Open the linked wallet.',
  'Yêu cầu thanh toán đã hết hạn. Tạo yêu cầu mới.':
    'The payment request has expired. Create a new one.',
  'Đang gửi giao dịch đã xác nhận lên Fuji…': 'Sending the confirmed transaction to Fuji…',
  'Ví chưa đủ test AVAX cho phí giao dịch trên Fuji.':
    'Your wallet does not have enough test AVAX for the Fuji network fee.',
  'Đã gửi giao dịch. Đang đợi xác nhận trên Avalanche Fuji…':
    'Transaction sent. Waiting for Avalanche Fuji to confirm…',
  'Giao dịch không thành công. Kivuno chưa cấp quyền.':
    'The transaction failed. Your plan has not changed.',
  'Receipt đã có. Máy chủ đang xác minh; kiểm tra lại sau ít phút.':
    'The receipt is in. The server is verifying it; check again in a few minutes.',
  'Thanh toán đã được xác minh. Đang cập nhật quyền Kivuno…':
    'Payment verified. Updating your plan…',
  'Gói Kivuno đã được cập nhật sau khi xác minh giao dịch Fuji.':
    'Your plan is updated. The Fuji transaction is verified.',
  'Bạn đã từ chối chữ ký hoặc giao dịch. Kivuno chưa ghi nhận thanh toán.':
    'You declined the signature or transaction. No payment was recorded.',
  'Đã hủy yêu cầu thanh toán. Chưa có giao dịch nào được gửi.':
    'Payment request cancelled. No transaction was sent.',
  'Đang xác minh transaction trên RPC Fuji…': 'Verifying the transaction on Fuji…',
  'Transaction vẫn đang chờ xác minh. Bạn có thể thử lại.':
    'The transaction is still waiting to be verified. You can try again.',
  'Thanh toán đã được xác minh và quyền Kivuno đã được cập nhật.':
    'Payment verified and your plan is updated.',
  'Đã kích hoạt {0} trong 30 ngày. Không tự gia hạn.':
    '{0} is active for 30 days. It does not renew by itself.',
  'Xem gói ': 'See ',
  'Xem gói miễn phí': 'See the free plan',
  'Gói đang dùng': 'Current plan',
  'Xem gói Free': 'See Free',
  'Gia hạn ': 'Renew ',
  'Mua gói ': 'Buy ',
  'Nâng cấp lên ': 'Upgrade to ',
  'Đổi sang ': 'Switch to ',
  'Gói & thanh toán': 'Plans and billing',
  'Đang tải thông tin tài khoản…': 'Loading your account…',
  'Gói hiện tại': 'Current plan',
  'Đang chờ thông tin gói': 'Waiting for plan details',
  ' · Dùng thử': ' · Trial',
  'Hết hạn': 'Ends',
  'Đăng xuất': 'Sign out',
  'Gói Free': 'Free plan',
  'Gói Free gồm 3 hồ sơ nhà cung cấp và tối đa 3 người mỗi nhóm. Gói này miễn phí.':
    'Free includes 3 agent accounts and up to 3 people per group. It costs nothing.',
  'Mỗi lần mua có hiệu lực 30 ngày. Bạn tự quyết định khi nào gia hạn.':
    'Each purchase lasts 30 days. You decide when to renew.',
  'Đổi gói bắt đầu kỳ mới ngay. Thời gian còn lại của gói cũ sẽ không được cộng hoặc hoàn lại.':
    'Changing plans starts a new period now. Time left on the old plan is not added or refunded.',
  'Gia hạn cùng gói sẽ nối thêm 30 ngày. Bạn xác nhận trước khi thanh toán.':
    'Renewing the same plan adds 30 days. You confirm before paying.',
  'Dùng thử 30 ngày ·': 'Try 30 days ·',
  'Tiếp tục thanh toán': 'Continue to payment',
  'Xem báo giá QR mô phỏng': 'See the simulated QR quote',
  'Tải Kivuno': 'Download Kivuno',
  'Profile theo gói': 'Profiles on this plan',
  'Chọn profile đang hoạt động': 'Choose your active profiles',
  'Profile vượt giới hạn vẫn được giữ lại nhưng tạm khóa. Bỏ chọn một profile đang hoạt động trước, rồi chọn profile muốn mở; desktop đồng bộ khi kết nối lại.':
    'Profiles over the limit are kept but locked. Untick an active profile first, then tick the one you want. The desktop app updates when it reconnects.',
  '· thiết bị …': '· device …',
  'Đang khóa': 'Locked',
  'Đang mở': 'Active',
  'Quay lại danh sách gói': 'Back to plans',
  'Thanh toán gói ': 'Pay for ',
  'Đối chiếu giao dịch Fuji': 'Check a Fuji transaction',
  'Thanh toán QR mô phỏng': 'Simulated QR payment',
  'Kiểm tra ví và số dư Fuji, sau đó xem lại yêu cầu trước khi ký.':
    'Check your Fuji wallet and balance, then review the request before you sign.',
  'Kiểm tra trạng thái giao dịch đã gửi và quyền sử dụng gói.':
    'Check the transaction you sent and the status of your plan.',
  'Kiểm tra báo giá VND trước khi tạo đơn thử.':
    'Check the VND quote before you create a test order.',
  'Thanh toán Fuji đang chờ địa chỉ token và hợp đồng. Bạn có thể liên kết ví; chưa thể tạo giao dịch.':
    'Fuji payments are waiting for a token and contract address. You can link a wallet, but not pay yet.',
  'Cấu hình thanh toán không trỏ tới Fuji. Giao dịch đã bị khóa để tránh gửi nhầm mạng.':
    'The payment settings do not point to Fuji. Payments are locked so nothing goes to the wrong network.',
  'Xác nhận trước khi ký': 'Confirm before you sign',
  'Kiểm tra yêu cầu thanh toán': 'Check the payment request',
  '· 30 ngày': '· 30 days',
  'Yêu cầu hết hạn': 'Request expires',
  'Địa chỉ ví và hợp đồng': 'Wallet and contract addresses',
  'Ví trả tiền': 'Paying wallet',
  'Hợp đồng nhận giao dịch': 'Payment contract',
  'Kho nhận USDC': 'USDC treasury',
  'Hợp đồng nhận chữ ký USDC đúng số tiền này rồi chuyển vào kho nhận. Giao dịch cần thêm test AVAX để trả gas; không có gia hạn tự động.':
    'The contract takes a USDC signature for exactly this amount and moves it to the treasury. You also need test AVAX for gas. Nothing renews by itself.',
  'Thanh toán': 'Pay',
  'Hủy yêu cầu': 'Cancel request',
  'Kiểm tra quyền': 'Check status',
  'Tiếp tục với': 'Continue with',
  'Mỗi lần mua cần bạn xác nhận. Người mua trả gas bằng test AVAX.':
    'You confirm every purchase. The buyer pays gas in test AVAX.',
  'Không tự gia hạn. Gia hạn cùng gói sớm sẽ nối thêm 30 ngày; đổi tier bắt đầu kỳ mới ngay, thời gian cũ không được cộng hoặc hoàn lại.':
    'Nothing renews by itself. Renewing the same plan early adds 30 days; changing plans starts a new period now, and old time is not added or refunded.',
  'Fuji USDC chỉ dùng để thử nghiệm, không có giá trị tiền thật. Hãy sao lưu ví trước khi đổi thiết bị.':
    'Fuji USDC is for testing and has no real value. Back up your wallet before you change devices.',
  'Ví thanh toán Fuji': 'Fuji payment wallet',
  'Đăng nhập': 'Sign in',
  'Đăng nhập để dùng {0}': 'Sign in to get {0}',
  'Tạo tài khoản': 'Create account',
  Đóng: 'Close',
  'Tên của bạn': 'Your name',
  'Mật khẩu': 'Password',
  'Tối thiểu 12 ký tự.': 'At least 12 characters.',
  'Quên mật khẩu?': 'Forgot password?',
  'Chưa có tài khoản? Đăng ký': 'No account yet? Sign up',
  'Đã có tài khoản? Đăng nhập': 'Already have an account? Sign in',
  'Đang tải tài khoản…': 'Loading your account…',
  'Chưa tải được biên nhận trước. Bấm xác nhận để tiếp tục đơn của tài khoản.':
    'Could not load the earlier receipt. Press confirm to continue your order.',
  'Nội dung mua gói hoặc ví nhận không khớp. Chưa ký. Tải lại trang để kiểm tra.':
    'The purchase details or receiving wallet do not match. Nothing was signed. Reload to check.',
  'Trình duyệt này chưa có khóa ví của bạn. Dùng trình duyệt đã tạo ví hoặc khôi phục bản sao lưu bên dưới; không tạo ví thay thế.':
    'This browser does not have your wallet key. Use the browser that created the wallet, or restore the backup below. A replacement wallet will not be created.',
  'Xác nhận gói ': 'Confirm ',
  'Đã ghi biên nhận Fuji': 'Recorded on Fuji',
  'Demo cuộc thi · Không thu tiền. Gói có hiệu lực 30 ngày sau khi Fuji xác nhận biên nhận.':
    'Contest demo, no charge. The plan lasts 30 days once Fuji confirms the receipt.',
  'Giá mô phỏng:': 'Simulated price:',
  'USDC / 30 ngày': 'USDC / 30 days',
  'Thực trả: 0 USDC': 'You pay: 0 USDC',
  'Phí mạng do Kivuno trả bằng test AVAX miễn phí trên Fuji. Bạn không cần nạp USDC hoặc AVAX.':
    'Kivuno pays the network fee with free test AVAX on Fuji. You do not need USDC or AVAX.',
  'Ví của bạn ký mua gói qua hợp đồng KivunoPlans. Hợp đồng chuyển tiếp 0 USDC về ví chủ; Kivuno trả test gas.':
    'Your wallet signs the purchase through the KivunoPlans contract. The contract passes 0 USDC to the treasury; Kivuno pays the test gas.',
  'Ví của bạn': 'Your wallet',
  'Ví chủ nhận 0 USDC': 'Treasury receives 0 USDC',
  'Xem hợp đồng mua gói KivunoPlans ↗': 'See the KivunoPlans contract ↗',
  'Ví riêng của tài khoản': 'Your account wallet',
  'Ví được tạo khi đăng ký hoặc đăng nhập. Chỉ ví này ký yêu cầu mua gói của tài khoản.':
    'The wallet is made when you sign up or sign in. Only this wallet signs purchases for your account.',
  'Ví tài khoản chưa sẵn sàng. Hãy đăng nhập lại.':
    'Your account wallet is not ready. Sign in again.',
  'Khóa ví được mã hóa trên trình duyệt tạo ví. Bạn có thể tải bản sao lưu tại trình duyệt đó.':
    'The wallet key is encrypted in the browser that made it. You can download a backup from that browser.',
  'Tải bản sao lưu mã hóa': 'Download encrypted backup',
  'Khôi phục ví từ bản sao lưu': 'Restore wallet from a backup',
  'Đã khôi phục ví. Bấm ký mua gói để tiếp tục.': 'Wallet restored. Sign to continue.',
  'Biên nhận đã gửi, đang chờ Fuji xác nhận. Kiểm tra lại để đồng bộ gói; thao tác này không tạo giao dịch mới.':
    'Receipt sent, waiting for Fuji to confirm. Check again to update your plan; this does not create a new transaction.',
  'Gói đã được cập nhật. Hết hạn': 'Your plan is updated. Ends',
  'Xem giao dịch thật trên Fuji ↗': 'See the real transaction on Fuji ↗',
  'Giao dịch thất bại. Chưa cấp gói. Quay lại danh sách gói để thử đơn mới.':
    'The transaction failed. Your plan has not changed. Go back to plans to try a new order.',
  'Ký mua gói · 0 USDC': 'Sign for 0 USDC',
  'Kiểm tra biên nhận': 'Check receipt',
  'Đang xử lý…': 'Working…',
  'Về danh sách gói': 'Back to plans',
  'Trên Explorer, ví trả gas gọi KivunoPlans. Hai sự kiện Transfer ghi ví của bạn → hợp đồng → ví chủ, đều 0 USDC. PlanPaid ghi gói và hạn dùng do hợp đồng xác nhận.':
    'In the explorer, the gas wallet calls KivunoPlans. Two Transfer events show your wallet → contract → treasury, both 0 USDC. PlanPaid records the plan and end date the contract confirmed.',
  'Không tự gia hạn. Gia hạn cùng gói nối thêm 30 ngày; đổi gói bắt đầu kỳ mới ngay. Giá 2 và 6 USDC chỉ để minh họa.':
    'Nothing renews by itself. Renewing the same plan adds 30 days; changing plans starts a new period now. The 2 and 6 USDC prices are only examples.',
  'Thanh toán demo miễn phí': 'Free demo checkout',
  'Tài khoản đã thay đổi. Tải lại trang.': 'Your account has changed. Reload the page.',
  'Liên kết ví đã thay đổi. Tải lại trang.': 'The wallet link has changed. Reload the page.',
  'Tài khoản đã liên kết một ví khác. Tải lại trang.':
    'This account is linked to another wallet. Reload the page.',
  'Mở ví cũ đã liên kết để xác nhận địa chỉ này.':
    'Open the wallet you linked before to confirm this address.',
  'Chọn đúng địa chỉ ví cũ đã liên kết.': 'Choose the wallet address you linked before.',
  'Chưa đọc được số dư Fuji.': 'Could not read the Fuji balance.',
  'Ví riêng của tài khoản Kivuno': 'Your Kivuno account wallet',
  'Đang mở ví tài khoản…': 'Opening your account wallet…',
  'Thanh toán QR dùng ngân hàng mô phỏng. Kivuno dùng ví phát hành để ghi biên nhận lên Fuji.':
    'QR payment uses a simulated bank. Kivuno records the receipt on Fuji from its issuing wallet.',
  'Ví này đã liên kết với tài khoản. Trên thiết bị mới, chọn bản sao lưu để mở lại ví.':
    'This wallet is linked to your account. On a new device, choose your backup to open it.',
  'Khôi phục ví': 'Restore wallet',
  'Thử lại': 'Try again',
  'Chưa tải được thông tin gói. Gói của bạn không thay đổi. Hãy thử lại.':
    'Your plan could not be loaded. It has not changed. Try again.',
  'Ví thanh toán Kivuno': 'Kivuno payment wallet',
  'Đang mở ví…': 'Opening wallet…',
  'Cập nhật số dư': 'Update balance',
  'Nạp token thử và sao lưu ví': 'Get test tokens and back up',
  'Dùng địa chỉ trên để nhận test USDC và test AVAX trên Avalanche Fuji. Lưu bản sao trước khi xóa dữ liệu trình duyệt hoặc đổi máy.':
    'Use the address above to receive test USDC and test AVAX on Avalanche Fuji. Save a backup before you clear browser data or change computers.',
  'Nhận test USDC': 'Get test USDC',
  'Nhận test AVAX': 'Get test AVAX',
  'Đã dùng ví ngoài trước đây?': 'Used an external wallet before?',
  'Dùng ví cũ': 'Use old wallet',
  'Ký bằng ví cũ để đổi sang ví Kivuno': 'Sign with the old wallet to move to the Kivuno wallet',
  'Chưa tạo được ví.': 'Could not create the wallet.',
  'Đổi địa chỉ sau khi kỳ trả phí và các yêu cầu thanh toán đã kết thúc. Số dư ở lại ví cũ.':
    'You can change address after your paid period and payment requests have ended. The balance stays in the old wallet.',
  'Mở lại ví': 'Open wallet again',
  'Ngân hàng': 'Bank',
  'Chủ tài khoản': 'Account name',
  'Số tài khoản thử': 'Test account number',
  'Nội dung chuyển khoản': 'Transfer note',
  'Số tiền': 'Amount',
  'Ngân hàng mô phỏng': 'Simulated bank',
  'Chuyển thử cho': 'Send a test transfer to',
  '. Thao tác này chỉ ghi vào sổ giao dịch cục bộ.': '. This only writes to a local ledger.',
  'Tài khoản nhận': 'Receiving account',
  'Số tiền (VND)': 'Amount (VND)',
  'Xác nhận chuyển thử': 'Confirm test transfer',
  'Trở về Kivuno': 'Back to Kivuno',
  'Đang tải giá gói…': 'Loading prices…',
  'Chuyển khoản mô phỏng chỉ mở trong bản demo cục bộ.':
    'Simulated transfers only open in the local demo.',
  'Tạo mã QR cho gói': 'Create a QR code for',
  'test USDC / 30 ngày': 'test USDC / 30 days',
  'mô phỏng': 'simulated',
  'Tạo mã QR cho gói ': 'Create a QR code for ',
  'Chọn gói': 'Choose a plan',
  'Chuyển khoản thử cho gói': 'Test transfer for',
  'Mã QR mở ngân hàng mô phỏng cho đơn này': 'QR code that opens the simulated bank for this order',
  'QR mở bản mô phỏng trên máy chạy Kivuno. Bạn có thể mở trực tiếp bằng nút bên dưới.':
    'The QR code opens the simulation on the computer running Kivuno. You can also open it with the button below.',
  'Mở ngân hàng mô phỏng': 'Open simulated bank',
  'Đơn dùng mức minh họa': 'This order uses a sample rate of',
  '/ USDC. Hiệu lực đến': '/ USDC. Valid until',
  'Đơn đã hết hạn. Hãy chọn gói để tạo đơn mới.':
    'The order has expired. Choose a plan to create a new one.',
  'Đã ghi nhận chuyển khoản thử': 'Test transfer recorded',
  'Kiểm chứng biên nhận': 'Verify receipt',
  'Chưa xác minh được biên nhận cục bộ.': 'Could not verify the local receipt.',
  'Đã kiểm chứng trên EVM cục bộ': 'Verified on the local EVM',
  'Mã cam kết': 'Commitment',
  'Đối chiếu biên nhận của gói': 'Compare the',
  'trên Fuji': 'receipt on Fuji',
  'Đăng nhập để tiếp tục.': 'Sign in to continue.',
  'Thanh toán mô phỏng chưa được bật.': 'Demo checkout is not turned on.',
  'Không tìm thấy biên nhận.': 'Receipt not found.',
  'Ví tài khoản chưa sẵn sàng. Đăng nhập lại để tạo ví.':
    'Your account wallet is not ready. Sign in again to create it.',
  'Chưa cấu hình hợp đồng KivunoPlans trên Fuji.':
    'The KivunoPlans contract on Fuji is not set up.',
  'Bạn đã đạt giới hạn 10 đơn demo hôm nay. Thử lại ngày mai.':
    'You reached today’s limit of 10 demo orders. Try again tomorrow.',
  'Biên nhận Fuji không khớp. Chưa cấp quyền sử dụng.':
    'The Fuji receipt does not match. Your plan has not changed.',
  'USDC chưa xác nhận đúng chữ ký, ví nhận và số tiền 0. Chưa cấp gói.':
    'USDC did not confirm the signature, recipient and zero amount. Your plan has not changed.',
  'Ví dự án chưa sẵn sàng. Bạn không cần nạp tiền.':
    'The project wallet is not ready. You do not need to add funds.',
  'Đơn cũ cần tạo lại để ví của bạn ký. Quay lại danh sách gói.':
    'This older order must be created again for your wallet to sign. Go back to plans.',
  'Cần chữ ký từ ví riêng của tài khoản.': 'A signature from your account wallet is required.',
  'Chữ ký không khớp ví tài khoản hoặc nội dung mua gói.':
    'The signature does not match your account wallet or this purchase.',
  'Dự án đang ghi biên nhận khác. Thử kiểm tra lại sau vài giây.':
    'Another receipt is being recorded. Check again in a few seconds.',
  'Hãy kiểm tra lại biên nhận.': 'Check the receipt again.',
  'Fuji chưa phản hồi. Hãy thử tạo lại đơn sau ít phút.':
    'Fuji is not responding. Try creating the order again in a few minutes.',
  'Mạng Fuji chưa sẵn sàng.': 'The Fuji network is not ready.',
  'Biên nhận trước đang chờ Fuji xác nhận. Thử lại sau.':
    'An earlier receipt is waiting for Fuji to confirm it. Try again later.',
  'Đơn đã hết hạn. Quay lại chọn gói để tạo đơn mới.':
    'The order has expired. Go back and choose a plan to create a new one.',
  'Ví tài khoản đã thay đổi. Hãy tạo đơn mới.': 'Your account wallet changed. Create a new order.',
  'Dự án đã dùng hết lượt ghi biên nhận demo hôm nay. Thử lại ngày mai.':
    'All demo receipts for today are used. Try again tomorrow.',
  'Cấu hình ví nhận đã thay đổi. Hãy tạo đơn mới.':
    'The receiving wallet changed. Create a new order.',
  'Hợp đồng hoặc ví trả gas chưa sẵn sàng. Bạn không cần nạp tiền.':
    'The contract or the wallet that pays gas is not ready. You do not need to add funds.',
  'Hợp đồng USDC không khớp miền chữ ký.': 'The USDC contract does not match the signature.',
  'Ví dự án chưa đủ gas hoặc mạng đang bận. Bạn không cần nạp tiền.':
    'The project wallet is low on gas or the network is busy. You do not need to add funds.',
  'Đơn đã thay đổi. Hãy kiểm tra lại.': 'The order changed. Check it again.',
  'Fuji tạm thời chưa phản hồi. Kiểm tra lại đơn để tiếp tục; bạn không cần nạp tiền.':
    'Fuji is not responding right now. Check the order again to continue. You do not need to add funds.',
  'Chờ biên nhận Fuji hiện tại hoàn tất trước khi đổi ví.':
    'Wait for the current Fuji receipt to finish before changing wallets.',
  'Tài khoản này đã dùng thử 30 ngày.': 'This account has already used its 30-day trial.',
  'Tài khoản đang có gói trả phí còn hiệu lực.': 'This account already has an active paid plan.',
  'Chế độ demo chỉ ghi biên nhận 0 USDC. Tải lại trang.':
    'Demo mode only records 0 USDC receipts. Reload the page.',
  'Luồng thu test USDC đã tắt. Tải lại trang để dùng biên nhận 0 USDC.':
    'Test USDC payments are off. Reload the page to use 0 USDC receipts.',
  'Phiên tài khoản đã thay đổi. Đăng nhập lại.': 'Your account session changed. Sign in again.',
  'Chưa tạo được ví tài khoản. Hãy thử đăng nhập lại.':
    'Could not create your account wallet. Sign in again.',
  'Liên kết ví đã thay đổi. Đăng nhập lại để kiểm tra.':
    'The linked wallet changed. Sign in again to check it.',
  'Không mở được bộ nhớ ví của trình duyệt.': 'Could not open the browser’s wallet storage.',
  'Không lưu hoặc đọc được ví trên thiết bị này.':
    'Could not save or read the wallet on this device.',
  'Phiên Kivuno đã thay đổi. Hãy đăng nhập lại.': 'Your Kivuno session changed. Sign in again.',
  'Bản sao ví không hợp lệ hoặc thuộc tài khoản Kivuno khác.':
    'This wallet backup is not valid or belongs to another Kivuno account.',
  'Địa chỉ trong bản sao không khớp với ví đang liên kết.':
    'The address in the backup does not match the linked wallet.',
  'Không giải mã được ví này với tài khoản Kivuno hiện tại.':
    'This wallet cannot be unlocked with the current Kivuno account.',
  'Địa chỉ ví không khớp với bản sao.': 'The wallet address does not match the backup.',
  'Hãy chọn tệp sao lưu JSON do Kivuno tạo.': 'Choose a JSON backup file made by Kivuno.',
  'Không đọc được tệp sao lưu JSON.': 'Could not read the JSON backup file.',
  'Tỷ lệ minh họa VND/USDC không hợp lệ.': 'The sample VND/USDC rate is not valid.',
  'Không tìm thấy đơn chuyển khoản.': 'Transfer order not found.',
  'Giao dịch mô phỏng không khớp với đơn.': 'The sample transfer does not match the order.',
  'Demo ngân hàng cục bộ chưa bật.': 'The local bank demo is not turned on.',
  'Đăng nhập Kivuno để xem đơn của bạn.': 'Sign in to Kivuno to see your order.',
  'Kiểm tra lại tài khoản mô phỏng, số tiền và nội dung chuyển khoản.':
    'Check the sample account, amount and transfer note.',
  'Đơn chuyển khoản đã hết hiệu lực.': 'The transfer order has expired.',
  'Gia hạn thêm 30 ngày': 'Renew for 30 more days',
};

// The billing API also returns English messages. Keep the wire text intact for other clients.
const vietnamese = new Map(Object.entries(english).map(([vi, en]) => [en, vi]));
const serverErrors: Record<string, string> = {
  'Missing or invalid local request token.':
    'Phiên làm việc đã thay đổi. Tải lại trang rồi thử lại.',
  'Your local session expired. Reload the workspace.':
    'Phiên làm việc đã hết hạn. Hãy tải lại trang.',
  'Use the authenticated workspace gateway.':
    'Hãy mở không gian làm việc qua cổng truy cập đã xác thực.',
  'Use the canonical RELAY website for sign-in and machine connections.':
    'Hãy dùng trang RELAY chính thức để đăng nhập và kết nối máy.',
  'Cross-origin requests are not allowed.':
    'Không thể gửi yêu cầu từ nguồn khác. Hãy mở lại trang Kivuno chính thức.',
  'A verified workspace origin is required.':
    'Không xác minh được nguồn yêu cầu. Hãy mở lại không gian làm việc.',
  'Cross-site requests are not allowed.':
    'Không thể gửi yêu cầu từ trang web khác. Hãy mở lại Kivuno.',
  'RELAY only accepts requests to its local address.':
    'RELAY chỉ nhận yêu cầu gửi đến địa chỉ cục bộ.',
  'Use application/json for workspace changes.':
    'Yêu cầu thay đổi không gian làm việc phải dùng định dạng application/json.',
  'Open this workspace in RELAY Desktop.': 'Hãy mở không gian làm việc này trong RELAY Desktop.',
  'A verified application origin is required.':
    'Không xác minh được nguồn yêu cầu. Hãy mở lại ứng dụng.',
  'Failed to create user': 'Chưa tạo được tài khoản. Hãy thử lại.',
  'Failed to create session': 'Chưa tạo được phiên đăng nhập. Hãy đăng nhập lại.',
  'Invalid origin': 'Nguồn yêu cầu không hợp lệ. Hãy mở lại trang Kivuno.',
  'Missing or null Origin': 'Thiếu thông tin về nguồn yêu cầu. Hãy mở lại trang Kivuno.',
  'Account operation unavailable.': 'Chưa thực hiện được thao tác với tài khoản. Hãy thử lại sau.',
  'id: Invalid UUID': 'Mã đơn không hợp lệ. Kiểm tra lại liên kết.',
  'RELAY is finishing a safe update. Retry after it restarts.':
    'RELAY đang hoàn tất bản cập nhật an toàn. Hãy thử lại sau khi RELAY khởi động lại.',
  'Use a name, valid email and a password with 12–128 characters.':
    'Nhập tên, email hợp lệ và mật khẩu dài từ 12 đến 128 ký tự.',
  'This email domain is reserved.': 'Tên miền email này đã được dành riêng.',
  'User already exists.': 'Tài khoản này đã tồn tại.',
  'User already exists. Use another email.': 'Tài khoản này đã tồn tại. Hãy dùng email khác.',
  'Invalid email': 'Email không hợp lệ.',
  'Invalid email or password': 'Email hoặc mật khẩu không đúng.',
  'Sign in to Kivuno first.': 'Hãy đăng nhập Kivuno trước.',
  'Sign in to your cloud workspace.': 'Đăng nhập vào không gian làm việc trên đám mây.',
  'Kivuno cannot be reached. Check your connection and try again.':
    'Không kết nối được với Kivuno. Kiểm tra kết nối mạng rồi thử lại.',
  'Workspace unavailable. Try again.': 'Chưa mở được không gian làm việc. Hãy thử lại.',
  'The request could not be completed.': 'Không thực hiện được yêu cầu.',
  'Local receipt chain does not match.': 'Mạng của biên nhận cục bộ không khớp.',
  'Local receipt journal does not match its signature.':
    'Nhật ký biên nhận cục bộ không khớp với chữ ký.',
  'Confirmed local receipt is missing from the ledger.':
    'Không tìm thấy biên nhận cục bộ đã xác nhận trong sổ giao dịch.',
  'Local receipt is pending. Check this order again.':
    'Biên nhận cục bộ đang chờ xác nhận. Kiểm tra lại đơn này.',
  'Local transaction does not match the simulated receipt.':
    'Giao dịch cục bộ không khớp với biên nhận mô phỏng.',
  'The recorded order changed.': 'Đơn đã ghi nhận có thay đổi.',
  'Local demo only.': 'Chỉ dùng trong bản demo cục bộ.',
  'Sign in to view the receipt.': 'Đăng nhập để xem biên nhận.',
  'Paid bank demo order not found.': 'Không tìm thấy đơn đã thanh toán qua ngân hàng mô phỏng.',
  'Sign in to use Kivuno billing.': 'Đăng nhập để quản lý gói và thanh toán trên Kivuno.',
  'Too many billing requests. Try again later.':
    'Có quá nhiều yêu cầu thanh toán. Hãy thử lại sau.',
  'The linked wallet changed. Reload billing before continuing.':
    'Ví liên kết đã thay đổi. Tải lại trang thanh toán trước khi tiếp tục.',
  'Wait until the current paid term ends before changing wallets.':
    'Hãy đợi kỳ trả phí hiện tại kết thúc rồi đổi ví.',
  'Verify the pending payment or wait for its intent to expire.':
    'Xác minh giao dịch đang chờ hoặc đợi yêu cầu thanh toán hết hạn.',
  'Wallet account changed.': 'Tài khoản dùng ví đã thay đổi.',
  'Choose each provider profile once.': 'Chỉ chọn mỗi hồ sơ nhà cung cấp một lần.',
  'Choose only provider profiles belonging to your account.':
    'Chỉ chọn hồ sơ nhà cung cấp thuộc tài khoản của bạn.',
  'Provider profile reservation was not found. Reserve it again.':
    'Không tìm thấy chỗ đã giữ cho hồ sơ nhà cung cấp. Hãy giữ chỗ lại.',
  'This profile is locked by the current plan quota.':
    'Hồ sơ này bị khóa do giới hạn của gói hiện tại.',
  'Duplicate provider profile IDs were supplied.': 'Mã hồ sơ nhà cung cấp bị trùng.',
  'Enter a valid EVM wallet address.': 'Nhập địa chỉ ví EVM hợp lệ.',
  'Wallet challenge is invalid or already used.':
    'Yêu cầu xác minh ví không hợp lệ hoặc đã được sử dụng.',
  'Wallet challenge expired. Create a new one.': 'Yêu cầu xác minh ví đã hết hạn. Tạo yêu cầu mới.',
  'Wallet signature is invalid.': 'Chữ ký ví không hợp lệ.',
  'Signature does not match the new wallet.': 'Chữ ký không khớp với ví mới.',
  'Changing wallets requires signatures from both the current and new wallet.':
    'Để đổi ví, hãy ký bằng cả ví hiện tại và ví mới.',
  'Current wallet signature is invalid.': 'Chữ ký của ví hiện tại không hợp lệ.',
  'Current wallet signature does not match.': 'Chữ ký không khớp với ví hiện tại.',
  'Cannot verify the old Fuji wallet right now. Retry later.':
    'Chưa xác minh được ví Fuji cũ. Hãy thử lại sau.',
  'Cannot verify the old Fuji subscription. Retry later.':
    'Chưa xác minh được gói cũ trên Fuji. Hãy thử lại sau.',
  'The old wallet still has an active Fuji subscription.':
    'Ví cũ vẫn còn gói đang hoạt động trên Fuji.',
  'Fuji must be configured to check the previous payment.':
    'Cần cấu hình Fuji để kiểm tra lần thanh toán trước.',
  'Wallet binding changed while this request was open. Create a new challenge.':
    'Liên kết ví đã thay đổi trong lúc xử lý yêu cầu. Tạo yêu cầu xác minh mới.',
  'This wallet is already linked to another Kivuno account.':
    'Ví này đã liên kết với tài khoản Kivuno khác.',
  'Wait for Fuji to confirm the previous payment window closed.':
    'Đợi Fuji xác nhận thời hạn thanh toán trước đã kết thúc.',
  'Link a wallet before creating a payment.': 'Liên kết ví trước khi tạo yêu cầu thanh toán.',
  'Fuji payment contract is not deployed or does not match its configuration.':
    'Hợp đồng thanh toán Fuji chưa được triển khai hoặc không khớp với cấu hình.',
  'Payment intent not found.': 'Không tìm thấy yêu cầu thanh toán.',
  'This payment intent was already verified with another transaction.':
    'Yêu cầu thanh toán này đã được xác minh bằng giao dịch khác.',
  'Fuji payment contract is unavailable.': 'Hợp đồng thanh toán Fuji hiện chưa sẵn sàng.',
  'Fuji RPC could not read this transaction. Retry shortly.':
    'Fuji RPC chưa đọc được giao dịch này. Hãy thử lại sau ít phút.',
  'No Fuji transaction was confirmed before this payment intent expired.':
    'Không có giao dịch Fuji nào được xác nhận trước khi yêu cầu thanh toán hết hạn.',
  'The Fuji transaction failed; no entitlement was granted.':
    'Giao dịch Fuji thất bại. Kivuno chưa cấp quyền sử dụng gói.',
  'Transaction chain, contract, or payer does not match this payment intent.':
    'Mạng, hợp đồng hoặc người trả tiền không khớp với yêu cầu thanh toán.',
  'Transaction calldata is invalid for the configured payment contract.':
    'Dữ liệu giao dịch không hợp lệ với hợp đồng thanh toán đã cấu hình.',
  'Transaction calldata does not match this payment intent.':
    'Dữ liệu giao dịch không khớp với yêu cầu thanh toán.',
  'Payment transaction was mined after the intent expired.':
    'Giao dịch được ghi vào khối sau khi yêu cầu thanh toán hết hạn.',
  'Expected one PlanPaid event from the configured contract.':
    'Cần đúng một sự kiện PlanPaid từ hợp đồng đã cấu hình.',
  'Payment event could not be decoded.': 'Không giải mã được sự kiện thanh toán.',
  'Payment event does not match the server price, wallet, or plan.':
    'Giá, ví hoặc gói trong sự kiện thanh toán không khớp với thông tin trên máy chủ.',
  'Fuji USDC transfer to and from the payment contract is missing.':
    'Thiếu giao dịch chuyển USDC vào hoặc ra khỏi hợp đồng thanh toán trên Fuji.',
  'The payment contract did not mark this intent as used.':
    'Hợp đồng thanh toán chưa đánh dấu yêu cầu này là đã sử dụng.',
  'The configured contract does not show an active subscription.':
    'Hợp đồng đã cấu hình không ghi nhận gói nào đang hoạt động.',
  'Payment intent changed during verification.':
    'Yêu cầu thanh toán đã thay đổi trong lúc xác minh.',
  'This payment intent was already used by another transaction.':
    'Giao dịch khác đã sử dụng yêu cầu thanh toán này.',
  'This transaction log was already applied to another payment.':
    'Bản ghi giao dịch này đã được dùng cho lần thanh toán khác.',
  'This payment intent has already been applied.': 'Yêu cầu thanh toán này đã được áp dụng.',
};

// The server joins field validation errors and can report the same constraint twice.
const bankFields = new Map([
  [
    'accountNumber: Too big: expected string to have <=40 characters',
    'Số tài khoản nhận không được dài quá 40 ký tự.',
  ],
  [
    'reference: Too big: expected string to have <=80 characters',
    'Nội dung chuyển khoản không được dài quá 80 ký tự.',
  ],
  [
    'amountVnd: Too big: expected int to be <=9007199254740991',
    'Số tiền vượt quá giới hạn cho phép.',
  ],
]);

function translateServerError(text: string) {
  if (/^(?:accountNumber|reference|amountVnd): /.test(text)) {
    const fields = text.split('; ').map((message) => bankFields.get(message));
    if (fields.every(Boolean)) return [...new Set(fields)].join(' ');
  }
  const limit = /^This plan supports up to (\d+) active profiles\.$/.exec(text);
  if (limit) return 'Gói này hỗ trợ tối đa ' + limit[1] + ' hồ sơ đang hoạt động.';
  const failure = /^Request failed \((\d{3})\)$/.exec(text);
  if (failure) return 'Yêu cầu thất bại (' + failure[1] + ')';
  return vietnamese.get(text) ?? (Object.hasOwn(serverErrors, text) ? serverErrors[text] : text);
}

/** `{0}` and `{1}` in the text are replaced by the values, in order. */
export function tr(text: string, ...values: unknown[]) {
  const words =
    portalLocale() === 'en'
      ? Object.hasOwn(english, text)
        ? english[text]
        : text
      : translateServerError(text);
  return words.replace(/\{(\d)\}/g, (_, index) => String(values[Number(index)]));
}

export const dateLocale = () => (portalLocale() === 'en' ? 'en-US' : 'vi-VN');
