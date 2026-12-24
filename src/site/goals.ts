import type { AgentId } from '../relay/scene';

type Text = { vi: string; en: string };
export type Goal = {
  id: string;
  name: Text;
  tasks: Record<AgentId, Text>;
  file: string;
  diff: string[];
};

/** Sample goals for the home page. Nothing here is sent anywhere. */
export const goals: Goal[] = [
  {
    id: 'app',
    name: { vi: 'Trợ lý nghiên cứu', en: 'A research assistant' },
    tasks: {
      ari: { vi: 'API tìm kiếm', en: 'Search API' },
      nova: { vi: 'Màn hình kết quả', en: 'Results screen' },
      sol: { vi: 'Đọc đề bài', en: 'Read the brief' },
    },
    file: 'src/search.ts',
    diff: [
      ' export async function search(query, user) {',
      '-  return index.find(query)',
      '+  await requireAccess(user)',
      '+  return withSources(index.find(query))',
      ' }',
    ],
  },
  {
    id: 'shop',
    name: { vi: 'Thanh toán cho cửa hàng', en: 'A shop checkout' },
    tasks: {
      ari: { vi: 'Đơn hàng', en: 'Order service' },
      nova: { vi: 'Trang thanh toán', en: 'Checkout page' },
      sol: { vi: 'Thử lỗi', en: 'Break it' },
    },
    file: 'src/orders.ts',
    diff: [
      ' export async function placeOrder(cart) {',
      '-  const total = cart.total',
      '+  const total = priceFromServer(cart)',
      '+  await reserveStock(cart)',
      ' }',
    ],
  },
  {
    id: 'deck',
    name: { vi: 'Bản thuyết trình', en: 'A pitch deck' },
    tasks: {
      ari: { vi: 'Soạn slide', en: 'Write the slides' },
      nova: { vi: 'Biểu đồ', en: 'Draw the charts' },
      sol: { vi: 'Tìm nguồn', en: 'Find sources' },
    },
    file: 'deck/03-market.md',
    diff: [
      ' ## Who needs this',
      '-Everyone who writes code.',
      '+Teams running two or more coding agents.',
      '+Source: customer interviews, slide 9.',
      ' ',
    ],
  },
];
