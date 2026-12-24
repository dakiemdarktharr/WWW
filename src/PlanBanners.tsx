import { ArrowRight } from 'lucide-react';
import { useId } from 'react';
import './plan-banners.css';

export type PlanTier = 'free' | 'plus' | 'max';

type Props = {
  locale?: 'vi' | 'en';
  selected?: PlanTier | null;
  onSelect?: (tier: PlanTier) => void;
  hrefBase?: string;
  disabled?: boolean;
  trialAvailable?: boolean;
  actionLabel?: (tier: PlanTier) => string;
};

const tiers: PlanTier[] = ['free', 'plus', 'max'];
const names = { free: 'Free', plus: 'Plus', max: 'Max' };
const prices = { free: 0, plus: 2, max: 6 };

/** One table of three plans: read down a column to compare. */
export function PlanBanners({
  locale = 'en',
  selected,
  onSelect,
  hrefBase = '/billing',
  disabled = false,
  trialAvailable = true,
  actionLabel,
}: Props) {
  const en = locale === 'en';
  const id = useId();
  return (
    <div className="plan-banners" role="group" aria-label={en ? 'Kivuno plans' : 'Các gói Kivuno'}>
      {tiers.map((tier) => {
        const action = actionLabel
          ? actionLabel(tier)
          : tier === 'free'
            ? en
              ? 'Start free'
              : 'Dùng miễn phí'
            : trialAvailable
              ? en
                ? 'Try 30 days'
                : 'Dùng thử 30 ngày'
              : en
                ? 'Choose plan'
                : 'Chọn gói';
        const limit = { free: '3', plus: '10', max: en ? 'Unlimited' : 'Không giới hạn' }[tier];
        const contents = (
          <>
            <span className="plan-banner-name">{names[tier]}</span>
            <span className="plan-banner-limit" id={`${id}-${tier}-limit`}>
              <strong>{limit}</strong>{' '}
              {en ? 'agent accounts and people per group' : 'tài khoản agent và người mỗi nhóm'}
            </span>
            <span className="plan-banner-price">
              <strong>{prices[tier]}</strong>{' '}
              {tier === 'free'
                ? en
                  ? 'USDC, always'
                  : 'USDC, mãi mãi'
                : en
                  ? 'test USDC a month'
                  : 'USDC thử nghiệm mỗi tháng'}
            </span>
            <span className="plan-banner-action">
              {action}
              <ArrowRight size={20} aria-hidden="true" />
            </span>
          </>
        );
        const shared = {
          className: `plan-banner plan-banner--${tier}${selected === tier ? ' is-selected' : ''}`,
          'aria-label': `${names[tier]} · ${prices[tier]} ${tier === 'free' ? (en ? 'free forever' : 'miễn phí trọn đời') : en ? 'simulated USDC per month, actual payment 0 USDC' : 'USDC mô phỏng mỗi tháng, thực trả 0 USDC'} · ${action}`,
          'aria-describedby': `${id}-${tier}-limit`,
        };
        return onSelect ? (
          <button
            {...shared}
            key={tier}
            type="button"
            aria-pressed={selected === tier}
            disabled={disabled}
            onClick={() => onSelect(tier)}
          >
            {contents}
          </button>
        ) : (
          <a {...shared} key={tier} href={`${hrefBase}?plan=${tier}`}>
            {contents}
          </a>
        );
      })}
      <p>
        {en
          ? 'Paid plans run on the Avalanche Fuji test network. You pay 0 real USDC.'
          : 'Gói trả phí chạy trên mạng thử nghiệm Avalanche Fuji. Bạn trả 0 USDC thật.'}
      </p>
    </div>
  );
}
