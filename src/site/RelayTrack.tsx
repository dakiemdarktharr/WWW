import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AgentId, RelayEvent, RelayScene, StageId } from '../relay/scene';
import { usePortalLocale } from '../PortalLocale';

const agents: { id: AgentId; name: string; tool: string }[] = [
  { id: 'ari', name: 'Ari', tool: 'Codex' },
  { id: 'nova', name: 'Nova', tool: 'Claude' },
  { id: 'sol', name: 'Sol', tool: 'Antigravity' },
];

type Props = {
  root: RefObject<HTMLElement | null>;
  scene: RefObject<RelayScene | null>;
  approved: boolean;
  usage: number;
  onEvent: (event: RelayEvent) => void;
  onReady: (drawn: boolean) => void;
};

/** The 3D track behind the story, plus the name tags that follow each agent. */
export default function RelayTrack({ root, scene, approved, usage, onEvent, onReady }: Props) {
  const { locale } = usePortalLocale();
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<Partial<Record<AgentId, HTMLButtonElement | null>>>({});
  const [state, setState] = useState<'loading' | 'ready' | 'still'>('loading');
  const latest = useRef({ approved, usage, onEvent, onReady });
  latest.current = { approved, usage, onEvent, onReady };

  useEffect(() => {
    const element = host.current,
      box = root.current;
    if (!element || !box) return;
    const controller = new AbortController();
    let gone = false;
    const still = () => {
      if (gone) return;
      setState('still');
      latest.current.onReady(false);
    };
    void import('../relay/scene')
      .then(({ createRelayScene }) =>
        createRelayScene(
          {
            root: box,
            host: element,
            stage: (id: StageId) => box.querySelector<HTMLElement>(`[data-stage="${id}"]`),
            labels: labels.current,
            approved: latest.current.approved,
            onEvent: (event) => latest.current.onEvent(event),
            onLost: still,
          },
          controller.signal,
        ),
      )
      .then((made) => {
        if (gone) return made.dispose();
        scene.current = made;
        made.setUsage(latest.current.usage);
        if (latest.current.approved) made.approve();
        setState('ready');
        latest.current.onReady(true);
      })
      .catch(still);
    return () => {
      gone = true;
      controller.abort();
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  return (
    <>
      <div ref={host} className="kv-track" data-track={state} aria-hidden="true" />
      <div className="kv-tags" data-track={state}>
        {agents.map((agent) => (
          <button
            key={agent.id}
            ref={(element) => {
              labels.current[agent.id] = element;
            }}
            type="button"
            className={`kv-tag ${agent.id}`}
            aria-label={`${agent.name}, ${agent.tool}. ${locale === 'vi' ? 'Nhấn để nhảy' : 'Press to make it jump'}`}
            onClick={() => scene.current?.poke(agent.id)}
          >
            {agent.name}
            <span> · {agent.tool}</span>
          </button>
        ))}
      </div>
    </>
  );
}
