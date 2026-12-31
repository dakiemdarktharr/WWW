import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowDown, ArrowUp, Check, GitBranch, Pause, Play } from 'lucide-react';
import { usePortalLocale } from './PortalLocale';

type Actor = 'you' | 'sade' | 'ari' | 'nova' | 'sol';
type ChatMessage = {
  id: string;
  actor: Actor;
  vi: string;
  en: string;
  attachment?: 'plan' | 'checkpoint' | 'review';
};

const participants: { id: Actor; name: string; role: string }[] = [
  { id: 'sade', name: 'Sade', role: 'Coordinator' },
  { id: 'ari', name: 'Ari', role: 'Codex' },
  { id: 'nova', name: 'Nova', role: 'Claude' },
  { id: 'sol', name: 'Sol', role: 'Antigravity' },
];

const conversation: ChatMessage[] = [
  {
    id: 'goal',
    actor: 'you',
    vi: 'Cả đội ơi, làm một trợ lý nghiên cứu cho UniHack nhé. Mình muốn có bản chạy thử hôm nay.',
    en: 'Team, let’s build a research assistant for UniHack. I’d love a working prototype today.',
  },
  {
    id: 'plan',
    actor: 'sade',
    vi: 'Mình chia việc nhé: @Ari làm API, @Nova làm giao diện, @Sol đọc tiêu chí. Mỗi phần sẽ có người kiểm tra độc lập.',
    en: 'Here’s the plan: @Ari takes the API, @Nova builds the interface, @Sol reads the brief. Each part gets an independent review.',
    attachment: 'plan',
  },
  {
    id: 'api',
    actor: 'ari',
    vi: '@Nova API tìm kiếm đã sẵn sàng trên máy của mình. Mình gửi schema để bạn nối giao diện.',
    en: '@Nova the search API is ready on my machine. Sharing the schema so you can connect the interface.',
  },
  {
    id: 'research',
    actor: 'sol',
    vi: 'Đã đưa tiêu chí và nguồn vào ngữ cảnh chung. Kết quả tìm kiếm cần dẫn nguồn ngay dưới mỗi câu trả lời.',
    en: 'The criteria and sources are in our shared context. Search results need a source below each answer.',
  },
  {
    id: 'ui',
    actor: 'nova',
    vi: 'Mình đã nối UI với API và thêm dẫn nguồn. @Ari mình cũng thấy một trường hợp chưa kiểm tra quyền truy cập.',
    en: 'The UI is connected and citations are in. @Ari I also found a case missing an access check.',
  },
  {
    id: 'handoff',
    actor: 'ari',
    vi: 'Mình đã sửa và bổ sung test. Usage đang gần mức dừng — gửi checkpoint, phần còn lại và kết quả test để bàn giao.',
    en: 'Fixed and covered with a test. I’m nearing my usage limit — handing over the checkpoint, remaining work, and test results.',
    attachment: 'checkpoint',
  },
  {
    id: 'transfer',
    actor: 'sade',
    vi: '@Nova tiếp quản từ checkpoint trên máy đồng đội. @Sol kiểm tra lại bản mới; kết quả review cũ không áp dụng cho thay đổi này.',
    en: '@Nova can continue from the checkpoint on a teammate’s machine. @Sol, review the new revision; the earlier review doesn’t cover this change.',
  },
  {
    id: 'ready',
    actor: 'sol',
    vi: 'Đã kiểm tra lại quyền truy cập và dẫn nguồn. Bản thay đổi sẵn sàng để bạn xem và quyết định.',
    en: 'Access checks and citations have been reviewed again. The changes are ready for you to inspect and decide.',
    attachment: 'review',
  },
];

/** A local, scripted product illustration. It never sends a prompt or approves real work. */
export default function PortalGroupChat() {
  const { locale } = usePortalLocale();
  const reduced = useReducedMotion();
  const copy = (vi: string, en: string) => (locale === 'vi' ? vi : en);
  const [messages, setMessages] = useState<ChatMessage[]>([conversation[0]]);
  const [progress, setProgress] = useState(1);
  const [cycle, setCycle] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(!document.hidden);
  const [draft, setDraft] = useState('');
  const [approved, setApproved] = useState(false);
  const [following, setFollowing] = useState(true);
  const [announcement, setAnnouncement] = useState({ vi: '', en: '' });
  const section = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const transcriptContent = useRef<HTMLDivElement>(null);
  const followingRef = useRef(true);
  const lastScroll = useRef({ scrollTop: 0, scrollHeight: 0 });
  const messageId = useRef(0);
  const reducedWasApplied = useRef(false);
  const finished = progress >= conversation.length;
  const playing = !paused && !reduced;

  function follow(value: boolean) {
    followingRef.current = value;
    setFollowing(value);
  }

  function scrollToLatest() {
    const element = transcript.current;
    if (!followingRef.current || !element) return;
    if (element.scrollHeight - element.scrollTop - element.clientHeight > 1)
      element.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
    lastScroll.current = { scrollTop: element.scrollTop, scrollHeight: element.scrollHeight };
  }

  useEffect(() => {
    const changed = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', changed);
    return () => document.removeEventListener('visibilitychange', changed);
  }, []);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.15,
    });
    if (section.current) observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!reduced) {
      reducedWasApplied.current = false;
      return;
    }
    if (reducedWasApplied.current) return;
    reducedWasApplied.current = true;
    setMessages((current) => [
      ...conversation,
      ...current.filter((item) => /^(local|reply|approved)-/.test(item.id)).slice(-8),
    ]);
    setProgress(conversation.length);
    setPaused(true);
  }, [reduced]);

  useEffect(() => {
    if (!playing || !visible || !pageVisible || !following) return;
    const timer = window.setTimeout(
      () => {
        if (finished) {
          // Keep the conversation moving without resetting the scroll position.
          // Bound the transcript so an open tab cannot accumulate an infinite DOM.
          const nextCycle = cycle + 1;
          setCycle(nextCycle);
          setMessages((current) => [
            ...current.slice(-15),
            { ...conversation[0], id: `goal-${nextCycle}` },
          ]);
          setProgress(1);
          setApproved(false);
        } else {
          setMessages((current) => [
            ...current.slice(-15),
            { ...conversation[progress], id: `${conversation[progress].id}-${cycle}` },
          ]);
          setProgress((current) => current + 1);
        }
      },
      finished ? 4200 : 2400,
    );
    return () => window.clearTimeout(timer);
  }, [progress, playing, visible, pageVisible, following, finished, cycle]);

  useEffect(() => {
    scrollToLatest();
  }, [messages, following, locale]);

  useEffect(() => {
    const observer = new ResizeObserver(scrollToLatest);
    if (transcriptContent.current) observer.observe(transcriptContent.current);
    return () => observer.disconnect();
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    const id = ++messageId.current;
    setPaused(true);
    follow(true);
    setMessages((current) => [
      ...current.slice(-14),
      { id: `local-${id}`, actor: 'you', vi: text, en: text },
      {
        id: `reply-${id}`,
        actor: 'sade',
        vi: 'Đã nhận lời nhắn trong bản mô phỏng. Nhấn phát để cả đội tiếp tục nhé.',
        en: 'Your message is in the demo. Press play to keep the team moving.',
      },
    ]);
    setDraft('');
    setAnnouncement({ vi: 'Đã gửi tin nhắn mô phỏng.', en: 'Demo message sent.' });
  }

  function approve() {
    if (approved) return;
    setApproved(true);
    setPaused(true);
    follow(true);
    setMessages((current) => [
      ...current.slice(-15),
      {
        id: `approved-${cycle}`,
        actor: 'you',
        vi: 'Mình đã duyệt bản thay đổi trong mô phỏng. Cảm ơn cả đội!',
        en: 'I’ve approved the changes in this demo. Thanks, team!',
      },
    ]);
    setAnnouncement({
      vi: 'Đã duyệt bản mô phỏng. Không có thay đổi nào được áp dụng vào dự án thật.',
      en: 'Demo approved. No real project changes were applied.',
    });
  }

  const speaker = participants.find((person) => person.id === conversation[progress]?.actor);
  return (
    <section className="kv-chat" id="chat" ref={section} aria-labelledby="chat-title">
      <h2 id="chat-title">
        {copy('Người và agent trong cùng một cuộc trò chuyện.', 'People and agents in one chat.')}
      </h2>
      <div className="kv-chat-window">
        <ul className="kv-crew" aria-label={copy('Đồng đội trong mô phỏng', 'Demo teammates')}>
          {participants.map((person) => (
            <li
              key={person.id}
              className={playing && !finished && speaker?.id === person.id ? 'is-speaking' : ''}
            >
              <img src={`/art/agents/${person.id}.webp`} alt="" width="96" height="96" />
              <strong>{person.name}</strong>
              <span>{person.id === 'sade' ? copy('Điều phối', 'Coordinator') : person.role}</span>
            </li>
          ))}
        </ul>
        <div className="kv-talk">
          <div className="kv-talk-head">
            <strong>{copy('Trò chuyện mẫu', 'Sample chat')}</strong>
            {!reduced && (
              <button
                type="button"
                className="kv-round"
                onClick={() => setPaused((value) => !value)}
                aria-label={
                  paused
                    ? copy('Tiếp tục mô phỏng', 'Resume demo')
                    : copy('Tạm dừng mô phỏng', 'Pause demo')
                }
              >
                {paused ? <Play size={18} /> : <Pause size={18} />}
              </button>
            )}
          </div>
          <div className="kv-log-wrap">
            <div
              className="kv-log"
              ref={transcript}
              role="log"
              aria-live="off"
              aria-label={copy('Cuộc trò chuyện mô phỏng', 'Demo conversation')}
              tabIndex={0}
              onScroll={(event) => {
                const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
                const last = lastScroll.current;
                lastScroll.current = { scrollTop, scrollHeight };
                if (scrollHeight - scrollTop - clientHeight < 65) follow(true);
                // A late event from our own scrolling can arrive after a new message made
                // the transcript taller. Only an upward scroll means someone is reading back.
                else if (scrollHeight <= last.scrollHeight && scrollTop < last.scrollTop)
                  follow(false);
              }}
            >
              <div ref={transcriptContent}>
                {messages.map((message, index) => {
                  const actor = participants.find((person) => person.id === message.actor);
                  const again = messages[index - 1]?.actor === message.actor;
                  return (
                    <motion.article
                      className={`kv-message ${message.actor}`}
                      key={message.id}
                      data-demo-message={message.id}
                      initial={reduced ? false : { opacity: 0, y: 28, scale: 0.8 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      transition={{ type: 'spring', stiffness: 380, damping: 19, mass: 0.8 }}
                    >
                      {!again && <strong>{actor?.name || copy('Bạn', 'You')}</strong>}
                      <p>
                        {message[locale]
                          .split(/(@[\p{L}\w]+)/u)
                          .map((part, i) =>
                            part.startsWith('@') ? <mark key={i}>{part}</mark> : part,
                          )}
                      </p>
                      {message.attachment === 'checkpoint' && (
                        <div className="kv-attachment">
                          <GitBranch size={20} aria-hidden="true" />
                          <strong>auth-checkpoint</strong>
                          {copy('đã test', 'tests pass')}
                        </div>
                      )}
                      {message.attachment === 'review' && (
                        <button
                          type="button"
                          className="kv-button"
                          onClick={approve}
                          disabled={approved}
                        >
                          <Check size={20} aria-hidden="true" />
                          {approved
                            ? copy('Đã duyệt bản demo', 'Demo approved')
                            : copy('Duyệt bản demo', 'Approve demo')}
                        </button>
                      )}
                    </motion.article>
                  );
                })}
              </div>
            </div>
            {!following && (
              <button type="button" className="kv-latest" onClick={() => follow(true)}>
                <ArrowDown size={18} aria-hidden="true" />
                {copy('Tin mới nhất', 'Latest messages')}
              </button>
            )}
          </div>
          <form className="kv-composer" onSubmit={submit}>
            <input
              aria-label={copy('Tin nhắn mô phỏng', 'Demo message')}
              value={draft}
              maxLength={500}
              autoComplete="off"
              placeholder={copy('Thử nhắn cho cả đội', 'Try messaging the team')}
              onChange={(event) => {
                setDraft(event.target.value);
                setPaused(true);
              }}
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label={copy('Gửi tin nhắn mô phỏng', 'Send demo message')}
            >
              <ArrowUp size={22} aria-hidden="true" />
            </button>
          </form>
          <span className="kv-unseen" role="status">
            {announcement[locale]}
          </span>
        </div>
      </div>
    </section>
  );
}
