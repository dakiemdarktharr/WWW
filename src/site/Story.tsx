import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, GitMerge } from 'lucide-react';
import type { AgentId, RelayEvent, RelayScene } from '../relay/scene';
import { usePortalLocale } from '../PortalLocale';
import RelayTrack from './RelayTrack';
import { goals } from './goals';

const team: { id: AgentId; name: string }[] = [
  { id: 'ari', name: 'Ari' },
  { id: 'nova', name: 'Nova' },
  { id: 'sol', name: 'Sol' },
];

/** The relay, told once down the page: plan, separate lanes, hand over, approve. */
export default function Story({ hero, onReady }: { hero: ReactNode; onReady: () => void }) {
  const { locale } = usePortalLocale();
  const say = (vi: string, en: string) => (locale === 'vi' ? vi : en);
  const root = useRef<HTMLDivElement>(null);
  const scene = useRef<RelayScene | null>(null);
  const handoff = useRef<HTMLDivElement>(null);
  const [goal, setGoal] = useState(goals[0]);
  const [usage, setUsage] = useState(100);
  const [past, setPast] = useState<Set<RelayEvent>>(new Set());
  const [approved, setApproved] = useState(false);
  const touched = useRef(false);

  const share = (value: number) => {
    setUsage(value);
    scene.current?.setUsage(value);
  };

  // Ari's usage drains once, when the panel is on screen. The slider takes over at any time.
  useEffect(() => {
    const element = handoff.current;
    if (!element) return;
    let frame = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return share(49);
        const from = performance.now() + 900;
        const step = (time: number) => {
          if (touched.current) return;
          const t = Math.min(1, Math.max(0, (time - from) / 2200));
          share(Math.round(100 - 51 * t * t * (3 - 2 * t)));
          if (t < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      },
      { threshold: 0.6 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);

  const handed = past.has('handed-over') || usage <= 50;
  const task = goal.tasks.ari[locale];

  return (
    <div className="kv-story" ref={root}>
      <RelayTrack
        root={root}
        scene={scene}
        approved={approved}
        usage={usage}
        onEvent={(event) => setPast((current) => new Set(current).add(event))}
        onReady={onReady}
      />

      <section className="kv-hero" aria-labelledby="home-title">
        <div className="kv-stage" data-stage="start" />
        {hero}
      </section>

      <div id="how">
        <section className="kv-plan" aria-labelledby="plan-title">
          <div className="kv-stage" data-stage="plan" />
          <div className="kv-copy">
            <h2 id="plan-title">
              {say(
                'Đưa mục tiêu cho Sade. Sade chia việc.',
                'Give Sade the goal. It splits the work.',
              )}
            </h2>
            <div
              className="kv-goals"
              role="group"
              aria-label={say('Chọn mục tiêu mẫu', 'Pick a sample goal')}
            >
              {goals.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === goal.id}
                  onClick={() => {
                    setGoal(item);
                    scene.current?.regoal();
                  }}
                >
                  {item.name[locale]}
                </button>
              ))}
            </div>
            <ul className="kv-tasks" aria-live="polite">
              {team.map((agent) => (
                <li key={agent.id} className={agent.id}>
                  <strong>{agent.name}</strong>
                  <span key={goal.id}>{goal.tasks[agent.id][locale]}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="kv-lanes" aria-labelledby="lanes-title">
          <h2 id="lanes-title">
            {say(
              'Mỗi agent làm trong bản sao repo riêng.',
              'Each agent works in its own copy of your repo.',
            )}
          </h2>
          <div className="kv-stage" data-stage="lanes" />
          <ul>
            <li>{say('Máy của bạn', 'Your computer')}</li>
            <li>{say('Máy chủ SSH', 'Your SSH server')}</li>
            <li>{say('Máy đồng đội', 'A teammate’s computer')}</li>
          </ul>
        </section>

        <section className="kv-handoff" aria-labelledby="handoff-title">
          <div className="kv-stage" data-stage="handoff" />
          <div className="kv-copy" ref={handoff}>
            <h2 id="handoff-title">
              {say(
                'Hết lượt dùng? Agent kế tiếp nhận việc.',
                'Out of usage? The next agent takes over.',
              )}
            </h2>
            <label className="kv-usage">
              <span>
                {say('Lượt dùng còn lại của Ari', 'Ari’s usage left')}
                <b aria-hidden="true">{usage}%</b>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={usage}
                style={{ '--fill': `${usage}%` } as React.CSSProperties}
                onChange={(event) => {
                  touched.current = true;
                  share(Number(event.target.value));
                }}
              />
            </label>
            <p className="kv-holder" aria-live="polite">
              <strong>{task}</strong>
              <span>
                Ari
                {handed && (
                  <>
                    <ArrowRight size={18} aria-label={say('chuyển sang', 'to')} />
                    <b>Nova</b>
                  </>
                )}
              </span>
            </p>
          </div>
        </section>

        <section className="kv-gate" aria-labelledby="gate-title">
          <div className="kv-stage" data-stage="gate" />
          <div className="kv-copy">
            <h2 id="gate-title">
              {say('Bạn duyệt thì mới được gộp.', 'Nothing merges until you say so.')}
            </h2>
            <figure className="kv-diff">
              <figcaption>{goal.file}</figcaption>
              <pre>
                {goal.diff.map((line, i) => (
                  <code
                    key={goal.id + i}
                    className={line[0] === '+' ? 'added' : line[0] === '-' ? 'removed' : undefined}
                  >
                    {line + '\n'}
                  </code>
                ))}
              </pre>
            </figure>
            <button
              type="button"
              className="kv-button lime"
              disabled={approved}
              onClick={() => {
                setApproved(true);
                scene.current?.approve();
              }}
            >
              {approved ? (
                <Check size={20} aria-hidden="true" />
              ) : (
                <GitMerge size={20} aria-hidden="true" />
              )}
              {approved
                ? say('Đã duyệt và gộp', 'Approved and merged')
                : say('Duyệt và gộp', 'Approve and merge')}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
