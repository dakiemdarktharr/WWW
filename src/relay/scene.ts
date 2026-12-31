import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  PMREMGenerator,
  RGBADepthPacking,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
  type Object3D,
} from 'three';
import { box, inflate, sweep } from './balloons';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  createFigures,
  type AgentId,
  INK,
  LIME,
  LILAC,
  PEARL,
  faceViewer,
  type Figure,
} from './figures';
import { createFront, distanceAtHeight, smoothPath, type Path, type Point } from './path';

/**
 * The relay track: three balloon agents carry a goal down the page. Lanes are Git worktrees,
 * air is usage left, and the gate only opens when the visitor approves.
 *
 * One world unit is one CSS pixel. The camera is orthographic, so a page point (x, y) sits on
 * the ground at (x, 0, y / sin(pitch)) and shadows fall on the page itself.
 */
export type { AgentId } from './figures';
export type StageId = 'start' | 'plan' | 'lanes' | 'handoff' | 'gate';
export type Rect = { x: number; y: number; w: number; h: number };
export type RelayEvent = 'planned' | 'handed-over' | 'at-gate' | 'merged';
export type RelayScene = {
  approve: () => void;
  setUsage: (percent: number) => void;
  poke: (id: AgentId) => void;
  /** A new goal lands on the coordinator. */
  regoal: () => void;
  dispose: () => void;
};
export type RelayOptions = {
  /** The positioned box that holds every stage; the canvas is laid over it. */
  root: HTMLElement;
  host: HTMLElement;
  stage: (id: StageId) => HTMLElement | null;
  labels: Partial<Record<AgentId, HTMLElement | null>>;
  onEvent: (event: RelayEvent) => void;
  onLost: () => void;
  approved: boolean;
};

const PITCH = (40 * Math.PI) / 180;
const SIN = Math.sin(PITCH);
const COS = Math.cos(PITCH);
const VIOLET = 0x6d47d9;
const RESERVE = 50;

const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rgb = (hex: number): [number, number, number] => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

type Spring = { value: number; speed: number };
const spring = (s: Spring, target: number, dt: number, stiffness: number, damping: number) => {
  // Two half steps keep a stiff spring stable at 30 frames a second.
  for (let i = 0; i < 2; i++) {
    const h = dt / 2;
    s.speed += ((target - s.value) * stiffness - s.speed * damping) * h;
    s.value += s.speed * h;
  }
  if (Math.abs(target - s.value) < 0.0015 && Math.abs(s.speed) < 0.012) {
    s.value = target;
    s.speed = 0;
    return false;
  }
  return true;
};

type Actor = Figure & {
  squash: Spring;
  lift: Spring;
  gaze: { x: number; y: number };
  x: number;
  z: number;
  air: number;
  turn: number;
};
type Runner = Actor & {
  id: AgentId;
  /** Travelled distance in shared front units. */
  along: number;
  hop: { from: number; to: number; time: number; length: number; height: number } | null;
  cheer: number;
};
type Parcel = {
  mesh: Mesh;
  owner: AgentId | 'finish' | null;
  slot: number;
  flight: { from: Vector3; time: number; delay: number } | null;
  size: Spring;
};

export async function createRelayScene(
  options: RelayOptions,
  signal: AbortSignal,
): Promise<RelayScene> {
  // Leaving while this module loads must not create a renderer that nobody disposes.
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const { root, host, stage, labels, onEvent, onLost } = options;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const renderer = new WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  renderer.setClearColor(0x000000, 0);
  // Neutral keeps the brand lime and violet true.
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const world = new Scene();
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<{ dispose: () => void }>();
  let environment: WebGLRenderTarget | null = null;
  let frame = 0;
  let disposed = false;
  const keep = <T extends BufferGeometry>(geometry: T) => {
    geometries.add(geometry);
    return geometry;
  };

  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 9000);
  const sun = new DirectionalLight(0xffffff, 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 1.6;
  sun.shadow.intensity = 0.85;
  world.add(sun, sun.target);
  world.add(new HemisphereLight(0xffffff, 0xcfc3ee, 0.7));
  world.environmentIntensity = 0.8;

  // Tubes fill with air as the front passes and stay full.
  const uFront = { value: 0 };
  const fill = (shader: { vertexShader: string; uniforms: Record<string, unknown> }) => {
    shader.uniforms.uFront = uFront;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aCentre;
attribute float aAlong;
uniform float uFront;
float air() {
  float k = clamp((uFront - aAlong) / 260.0, 0.0, 1.0);
  return k >= 1.0 ? 1.0 : 1.0 - exp(-5.5 * k) * cos(9.0 * k) * (1.0 - k);
}`,
      )
      .replace(
        '#include <begin_vertex>',
        `float filled = air();
vec3 transformed = aCentre + (position - aCentre) * vec3(mix(0.86, 1.0, filled), mix(0.07, 1.0, filled), mix(0.86, 1.0, filled));`,
      );
  };
  const track = new MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
  });
  track.onBeforeCompile = (shader) => {
    fill(shader);
    faceViewer(shader);
  };
  const trackDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  trackDepth.onBeforeCompile = fill;
  materials.add(track).add(trackDepth);

  const { latex, make } = createFigures(keep, materials);

  const ground = new Mesh(
    keep(new PlaneGeometry(1, 1)),
    new ShadowMaterial({ color: 0x2a1a55, opacity: 0.3 }),
  );
  materials.add(ground.material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  world.add(ground);

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    removeEventListener('scroll', scrolled);
    removeEventListener('pointermove', looked);
    removeEventListener('pointerdown', pressed);
    document.removeEventListener('visibilitychange', wake);
    reduced.removeEventListener('change', wake);
    canvas.removeEventListener('webglcontextlost', lost);
    environment?.dispose();
    for (const item of geometries) item.dispose();
    for (const item of materials) item.dispose();
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  }
  function lost(event: Event) {
    event.preventDefault();
    dispose();
    onLost();
  }
  const observer = new ResizeObserver(() => {
    needsLayout = true;
    wake();
  });
  let needsLayout = true;

  // ---- Balloon figures -------------------------------------------------------------------
  const actors = new Map<AgentId | 'sade', Actor>();
  for (const id of ['ari', 'nova', 'sol', 'sade'] as const) {
    const figure = make(id);
    world.add(figure.root);
    actors.set(id, {
      ...figure,
      squash: { value: 1, speed: 0 },
      lift: { value: 0, speed: 0 },
      gaze: { x: 0, y: 0 },
      x: 0,
      z: 0,
      air: 0,
      turn: 0,
    });
    await breathe();
    if (signal.aborted) {
      dispose();
      throw new DOMException('Aborted', 'AbortError');
    }
  }
  const sade = actors.get('sade')!;
  const runners = (['ari', 'nova', 'sol'] as const).map((id) =>
    Object.assign(actors.get(id)!, { id, along: -1, hop: null, cheer: 0 } as const),
  ) as unknown as Runner[];
  const [ari, nova] = runners;

  const parcelShape = keep(
    inflate(
      (x, y, z) =>
        box(0, 0, 0, 25, 22, 22, 13)(x, y, z) +
        2.6 * Math.exp(-((x / 3.4) ** 2)) +
        2.6 * Math.exp(-((z / 3.4) ** 2)),
      { min: [-32, -28, -28], max: [32, 28, 28] },
      2.2,
    ),
  );
  const makeParcel = (colour: number, slot: number): Parcel => {
    const mesh = new Mesh(parcelShape, latex(colour));
    mesh.castShadow = true;
    mesh.visible = false;
    world.add(mesh);
    return { mesh, owner: null, slot, flight: null, size: { value: 0, speed: 0 } };
  };
  const goal = makeParcel(LIME, 0);
  const parcels: Parcel[] = [makeParcel(LIME, 0), makeParcel(PEARL, 0), makeParcel(LILAC, 0)];

  // ---- Layout ----------------------------------------------------------------------------
  let unit = 1;
  let trunk: Path, lanes: [Path, Path, Path], exit: Path;
  let hub: Point, gate: Point, finish: Point;
  let length = { trunk: 0, lane: 0, stop: 0, exit: 0 };
  let start = 0;
  let boom: Group | null = null;
  const boomLift: Spring = { value: 0, speed: 0 };
  const built = new Group();
  world.add(built);
  const front = createFront();
  let shown = 0;
  let width = 0;
  const happened = new Set<RelayEvent>();
  let approved = options.approved;
  let usage = 100;

  const pageToWorld = (p: Point, up = 0): [number, number, number] => [p.x, up, p.y / SIN];

  function along(y: number) {
    if (y < hub.y) return distanceAtHeight(trunk, y);
    if (y < gate.y) return length.trunk + distanceAtHeight(lanes[1], y);
    return length.trunk + length.lane + distanceAtHeight(exit, y);
  }

  function layout() {
    needsLayout = false;
    const base = root.getBoundingClientRect();
    const rect = (id: StageId): Rect => {
      const r = stage(id)!.getBoundingClientRect();
      return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    };
    const s = rect('start'),
      p = rect('plan'),
      l = rect('lanes'),
      h = rect('handoff'),
      g = rect('gate');
    width = base.width;
    unit = clamp(width / 1180, 0.62, 1.22);
    const point = (r: Rect, x: number, y: number): Point => ({
      x: r.x + r.w * x,
      y: r.y + r.h * y,
    });
    const half: [number, number] = [40 * unit, 12 * unit];
    hub = point(p, 0.56, 0.54);
    gate = point(g, 0.5, 0.34);
    finish = point(g, 0.5, 0.84);
    trunk = smoothPath([
      point(s, 1.06, 0.74),
      point(s, 0.8, 0.88),
      point(s, 0.5, 0.84),
      point(s, 0.2, 0.9),
      { x: Math.max(half[0] + 6, s.x + s.w * 0.06), y: s.y + s.h + p.h * 0.02 },
      { x: mix(s.x + s.w * 0.06, hub.x, 0.42), y: mix(s.y + s.h, hub.y, 0.66) },
      hub,
    ]);
    const column = (i: number) => l.x + (l.w * (i * 2 + 1)) / 6;
    const lane = (i: number, x: number) => {
      const top = [
        hub,
        {
          x: mix(hub.x, column(i), [0.18, 0.42, 0.5][i]),
          y: mix(hub.y, l.y, [0.5, 0.42, 0.26][i]),
        },
        { x: column(i), y: l.y },
        { x: column(i), y: l.y + l.h * 0.45 },
        { x: column(i), y: l.y + l.h * 0.78 },
      ];
      const post = point(h, x, 0.5);
      return smoothPath(
        i === 0
          ? [...top, { x: post.x, y: h.y + h.h * 0.24 }, post]
          : [
              ...top,
              { x: post.x, y: h.y + h.h * 0.26 },
              { x: post.x, y: h.y + h.h * 0.74 },
              { x: mix(post.x, gate.x, 0.62), y: mix(h.y + h.h * 0.8, gate.y, 0.62) },
              gate,
            ],
      );
    };
    lanes = [lane(0, 0.17), lane(1, 0.5), lane(2, 0.84)];
    exit = smoothPath([
      gate,
      { x: gate.x, y: mix(gate.y, finish.y, 0.5) },
      { x: finish.x, y: finish.y },
    ]);
    length = {
      trunk: trunk.length,
      lane: lanes[1].length,
      stop: distanceAtHeight(lanes[1], lanes[0].at(lanes[0].length).y),
      exit: exit.length,
    };
    // The lead agent waits where the first screen has room.
    while (start < length.trunk && trunk.at(start).x > s.x + s.w * 0.3) start += 10;

    for (const child of [...built.children]) {
      child.traverse((object) => {
        if (object instanceof Mesh) {
          object.geometry.dispose();
          geometries.delete(object.geometry);
        }
      });
      built.remove(child);
    }
    const violet = rgb(VIOLET),
      deep = rgb(0x5a36c4),
      lime = rgb(LIME),
      lilac = rgb(0xc9b4ff),
      ink = rgb(0x24212b);
    const add = (geometry: BufferGeometry, parent: Group = built) => {
      const mesh = new Mesh(keep(geometry), track);
      mesh.customDepthMaterial = trackDepth;
      mesh.castShadow = mesh.receiveShadow = true;
      // Vertices move in the shader; the camera window already limits what is drawn.
      mesh.frustumCulled = false;
      parent.add(mesh);
      return mesh;
    };
    // Each run stops at the rim of the pad it meets.
    const run = (
      path: Path,
      order: (d: number) => number,
      from: Point | null,
      to: Point | null,
    ) => {
      const marks: number[] = [];
      const clear = (p: Point, pad: Point | null) =>
        !pad || Math.hypot(p.x - pad.x, (p.y - pad.y) / SIN) > 84 * unit;
      for (let d = 0; d < path.length; d += 6) {
        const p = path.at(d);
        if (clear(p, from) && clear(p, to)) marks.push(d);
      }
      add(
        sweep(
          marks.map((d) => pageToWorld(path.at(d), half[1])),
          {
            half,
            segment: 64 * unit,
            pinch: 0.34,
            along: order,
            colour: (i) => (i % 2 ? deep : violet),
          },
        ),
      );
      // Soft bumpers down both sides make it a lane rather than a pipe.
      const bumper = 9.5 * unit;
      for (const side of [-1, 1])
        add(
          sweep(
            marks.map((d) => {
              const p = path.at(d),
                h = path.heading(d);
              // Square to the direction of travel on the ground, not on the page.
              const gx = h.x,
                gz = h.y / SIN;
              const size = Math.hypot(gx, gz) || 1;
              const [x, y, z] = pageToWorld(p, half[1] + 9 * unit);
              const out = (half[0] - 4 * unit) * side;
              return [x - (gz / size) * out, y, z + (gx / size) * out];
            }),
            {
              half: [bumper, bumper],
              segment: 128 * unit,
              pinch: 0.22,
              along: order,
              colour: () => lilac,
              sides: 12,
            },
          ),
        );
    };
    // The track grows away from the letters, so distances on it are already in front units.
    run(trunk, (d) => d, null, hub);
    lanes.forEach((path, i) => {
      const reach = i === 0 ? length.stop : length.lane;
      run(
        path,
        (d) => length.trunk + (d / path.length) * reach,
        hub,
        i === 0 ? path.at(path.length) : gate,
      );
    });
    run(exit, (d) => length.trunk + length.lane + d, gate, finish);

    const pad = (at: Point, radius: number, order: number, colour: [number, number, number]) => {
      const circle = (r: number, up: number) =>
        Array.from({ length: 73 }, (_, i): [number, number, number] => {
          const a = (i / 72) * Math.PI * 2;
          return [at.x + Math.cos(a) * r, up, at.y / SIN + Math.sin(a) * r];
        });
      add(
        sweep(circle(radius, 17 * unit), {
          half: [17 * unit, 17 * unit],
          segment: (Math.PI * 2 * radius) / 16,
          pinch: 0.3,
          closed: true,
          along: () => order,
          colour: () => colour,
        }),
      );
      add(
        sweep(circle(radius * 0.5, 12 * unit), {
          half: [radius * 0.5, 12 * unit],
          segment: (Math.PI * 2 * radius) / 16,
          pinch: 0.3,
          closed: true,
          along: () => order,
          colour: (i) => (i % 2 ? deep : violet),
        }),
      );
    };
    pad(hub, 104 * unit, length.trunk - 60, lime);
    pad(lanes[0].at(lanes[0].length), 72 * unit, length.trunk + length.stop - 40, lime);
    pad(gate, 112 * unit, length.trunk + length.lane - 90, lime);
    pad(finish, 118 * unit, length.trunk + length.lane + length.exit - 40, lime);

    const archZ = gate.y / SIN + 150 * unit;
    const reach = 118 * unit,
      tall = 236 * unit,
      tube = 25 * unit;
    const arch: [number, number, number][] = [];
    for (let i = 0; i <= 90; i++) {
      const t = i / 90;
      const a = Math.PI * (1 - clamp((t - 0.24) / 0.52));
      const rise =
        t < 0.24 ? (t / 0.24) * (tall - reach) : t > 0.76 ? ((1 - t) / 0.24) * (tall - reach) : 0;
      arch.push([
        gate.x + (t < 0.24 ? -reach : t > 0.76 ? reach : Math.cos(a) * reach),
        t < 0.24 || t > 0.76 ? rise : tall - reach + Math.sin(a) * reach,
        archZ,
      ]);
    }
    const gateOrder = length.trunk + length.lane - 40;
    const archMesh = add(
      sweep(arch, {
        half: [tube, tube],
        segment: 52 * unit,
        pinch: 0.3,
        along: () => gateOrder,
        colour: (i) => (i % 2 ? rgb(PEARL) : lime),
        up: [0, 0, 1],
      }),
    );
    // Stands up rather than spreading from its centre line.
    const centres = archMesh.geometry.getAttribute('aCentre');
    for (let i = 0; i < centres.count; i++) centres.setY(i, 0);

    boom = new Group();
    boom.position.set(gate.x - reach, 64 * unit, archZ + 30 * unit);
    const rail: [number, number, number][] = [];
    for (let i = 0; i <= 44; i++) rail.push([(i / 44) * reach * 2.06, 0, 0]);
    add(
      sweep(rail, {
        half: [15 * unit, 15 * unit],
        segment: 36 * unit,
        pinch: 0.3,
        along: () => gateOrder + 20,
        colour: (i) => (i % 2 ? ink : lime),
      }),
      boom,
    );
    boom.rotation.z = boomLift.value;
    built.add(boom);

    // Until the gate opens the page keeps its place, so re-entering is always finished work.
    front.reach(start);
    window0 = null;
    const at = along(scrollY - pageTop() + innerHeight * 0.7);
    if (runners[0].along < 0) {
      front.reach(at);
      shown = front.value;
      for (const runner of runners) runner.along = target(runner);
      settle();
    } else {
      shown = Math.min(shown, length.trunk + length.lane + length.exit + 80 * unit);
      for (const runner of runners) {
        runner.along = target(runner);
        runner.hop = null;
      }
    }
    runners.forEach(place);
  }
  const pageTop = () => root.getBoundingClientRect().top + scrollY;

  // ---- Story -----------------------------------------------------------------------------
  function target(runner: Runner) {
    const i = runners.indexOf(runner);
    const queue = [0, 118, 236][i] * unit;
    const beside = [0, 24, 60][i] * unit;
    const spread = clamp((shown - length.trunk) / (320 * unit));
    let value = shown - mix(queue, beside, spread);
    if (runner.id === 'ari') return Math.min(value, length.trunk + length.stop);
    const wait = length.trunk + length.lane;
    return Math.min(approved ? wait + length.exit : wait, value);
  }
  function position(runner: Runner, value: number): Point {
    const i = runners.indexOf(runner);
    const side = runner.id === 'nova' ? -1 : 1;
    if (value <= length.trunk) return trunk.at(value);
    const d = value - length.trunk;
    if (i === 0) return lanes[0].at((d / length.stop) * lanes[0].length);
    if (d <= length.lane) {
      const q = lanes[i].at((d / length.lane) * lanes[i].length);
      // Side by side on the pad while they wait.
      const near = clamp((d - length.lane + 150 * unit) / (150 * unit));
      return { x: q.x + side * near * 52 * unit, y: q.y };
    }
    const q = exit.at(d - length.lane);
    const through = clamp((d - length.lane) / (length.exit * 0.3));
    const out = clamp((d - length.lane - length.exit * 0.62) / (length.exit * 0.38));
    return {
      x: q.x + side * mix(mix(52, 40, through), 74, out) * unit,
      y: q.y + out * 10 * unit,
    };
  }
  function place(runner: Runner) {
    const at = position(runner, runner.along);
    runner.x = at.x;
    runner.z = at.y / SIN;
  }
  const top = (actor: Actor) =>
    new Vector3(
      actor.x,
      actor.air + (bed() + actor.height * actor.pose.scale.y + 20) * 1,
      actor.z + 4,
    );
  const bed = () => 24 * unit;
  function send(parcel: Parcel, owner: Parcel['owner'], delay = 0, from?: Vector3) {
    parcel.owner = owner;
    parcel.flight = { from: from || parcel.mesh.position.clone(), time: 0, delay };
    parcel.mesh.visible = true;
  }
  function happen(event: RelayEvent, instant = false) {
    if (happened.has(event)) return;
    happened.add(event);
    if (event === 'planned') {
      const from = goal.mesh.position.clone();
      parcels.forEach((parcel, i) => send(parcel, runners[i].id, instant ? 9 : i * 0.09, from));
      sade.squash.speed -= instant ? 0 : 7;
    }
    if (event === 'handed-over') {
      parcels[0].slot = 1;
      send(parcels[0], 'nova', instant ? 9 : 0.1);
      if (!instant) ari.squash.speed -= 5;
    }
    if (event === 'merged') {
      parcels.forEach((parcel, i) => send(parcel, 'finish', instant ? 9 : i * 0.12));
      for (const runner of runners) if (runner !== ari) runner.cheer = instant ? 0 : 3;
    }
    if (instant)
      for (const parcel of parcels) {
        parcel.flight = null;
        parcel.size = { value: 1, speed: 0 };
      }
    onEvent(event);
  }
  function check(instant = false) {
    if (shown >= length.trunk - 6) happen('planned', instant);
    if (happened.has('planned') && usage <= RESERVE && ari.along >= length.trunk + length.stop - 4)
      happen('handed-over', instant);
    if (nova.along >= length.trunk + length.lane - 4 && !approved) happen('at-gate', instant);
    if (approved && nova.along >= length.trunk + length.lane + length.exit - 4)
      happen('merged', instant);
  }
  /** Everything above the current position is already finished after a jump or refresh. */
  function settle() {
    if (ari.along >= length.trunk + length.stop - 4 && shown > length.trunk + length.stop + 300) {
      usage = Math.min(usage, 46);
      ari.slack.value = 1 - usage / 100;
    }
    goal.size.value = shown >= length.trunk - 6 ? 0 : 1;
    check(true);
  }

  // ---- Drawing ---------------------------------------------------------------------------
  let window0: { top: number; height: number } | null = null;
  let tier = 0;
  const slow = { frames: 0, time: 0 };
  let shadowsDirty = true;
  function aim() {
    const top = Math.max(0, scrollY - pageTop());
    const view = innerHeight;
    if (window0 && top >= window0.top && top + view <= window0.top + window0.height) return;
    // The canvas is taller than the screen and moves with the page, so scrolling never tears it.
    const spare = Math.round(view * 0.3);
    const limit = Math.max(0, root.offsetHeight - view - spare * 2);
    const next = { top: Math.min(limit, Math.max(0, top - spare)), height: view + spare * 2 };
    const resized = !window0 || window0.height !== next.height;
    window0 = next;
    if (resized) {
      const ratio = [Math.min(devicePixelRatio, 1.75), Math.min(devicePixelRatio, 1.25), 1][tier];
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, next.height, false);
      canvas.style.width = width + 'px';
      canvas.style.height = next.height + 'px';
    }
    canvas.style.transform = `translate3d(0, ${next.top}px, 0)`;
    const cx = width / 2,
      cz = (next.top + next.height / 2) / SIN;
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = next.height / 2;
    camera.bottom = -next.height / 2;
    camera.position.set(cx, SIN * 4000, cz + COS * 4000);
    camera.lookAt(cx, 0, cz);
    camera.updateProjectionMatrix();
    sun.target.position.set(cx, 0, cz);
    sun.position.set(cx - 900, 1900, cz + 500);
    const deep = next.height / SIN / 2 + 260;
    const across = width / 2 + 260;
    const size = Math.hypot(across, deep);
    Object.assign(sun.shadow.camera, {
      left: -size,
      right: size,
      top: size * 0.94,
      bottom: -size * 0.94,
      near: 10,
      far: 5200,
    });
    sun.shadow.camera.updateProjectionMatrix();
    ground.position.set(cx, 0, cz);
    ground.scale.set(width * 1.2, (next.height / SIN) * 1.3, 1);
    shadowsDirty = true;
  }

  const pointer = { x: -1, y: -1 };
  function look(actor: Actor, dt: number) {
    let x = 0,
      y = 0;
    if (pointer.x >= 0 && !reduced.matches) {
      const px = actor.x,
        py = actor.z * SIN - (actor.air + actor.height * unit * 0.6) * COS;
      const dx = pointer.x - px,
        dy = pointer.y - py;
      const size = Math.hypot(dx, dy) || 1;
      const pull = Math.min(1, size / 90);
      x = (dx / size) * pull * 5;
      y = (-dy / size) * pull * 4;
    }
    const ease = 1 - Math.exp(-dt * 11);
    actor.gaze.x += (x - actor.gaze.x) * ease;
    actor.gaze.y += (y - actor.gaze.y) * ease;
    return Math.abs(x - actor.gaze.x) + Math.abs(y - actor.gaze.y) > 0.08;
  }

  function draw(actor: Actor, dt: number, holding: boolean) {
    let busy = spring(actor.squash, 1, dt, 420, 15);
    busy = spring(actor.lift, holding ? 1 : 0, dt, 160, 17) || busy;
    busy = look(actor, dt) || busy;
    const slack = actor.slack.value;
    const tall = clamp(actor.squash.value, 0.55, 1.5) * (1 - slack * 0.4);
    const broad = (1 / Math.sqrt(clamp(actor.squash.value, 0.55, 1.5))) * (1 + slack * 0.1);
    actor.root.position.set(actor.x, bed() - 5 * unit + actor.air, actor.z);
    actor.root.scale.setScalar(unit);
    // Leaning back shows the face to a camera that looks down.
    actor.pose.rotation.set(-0.4, actor.turn, slack * 0.3);
    actor.pose.scale.set(broad, tall, broad);
    actor.pose.position.y = 14 * (1 - slack);
    const flying = clamp(actor.air / (30 * unit));
    actor.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      arm.rotation.z =
        side * mix(mix(0.55, 0.12, slack), 2.72, actor.lift.value) +
        side * flying * 0.35 * (1 - actor.lift.value);
    });
    actor.legs.forEach((leg, i) => {
      const side = i ? 1 : -1;
      leg.rotation.set(flying * (i ? 0.7 : -0.5) - slack * 1.1, 0, side * (0.06 + slack * 0.35));
      leg.position.y = 28 - slack * 12;
    });
    actor.eyes.position.set(actor.gaze.x, actor.gaze.y - slack * 6, -Math.abs(actor.gaze.x) * 0.35);
    actor.eyes.scale.y = 1;
    return busy;
  }

  function move(runner: Runner, dt: number) {
    const goalAlong = target(runner);
    if (reduced.matches) {
      runner.along = goalAlong;
      runner.hop = null;
      runner.air = 0;
      place(runner);
      return false;
    }
    if (!runner.hop) {
      const left = goalAlong - runner.along;
      if (left > 5 * unit) {
        const hop = Math.min(left, clamp(left * 0.62, 84 * unit, 520 * unit));
        runner.hop = {
          from: runner.along,
          to: runner.along + hop,
          time: 0,
          length: clamp(0.24 + hop / (1300 * unit), 0.26, 0.4),
          height: clamp(hop * 0.55, 18 * unit, 104 * unit),
        };
        runner.squash.speed += 3.2;
      } else if (runner.cheer > 0) {
        runner.cheer--;
        runner.hop = {
          from: runner.along,
          to: runner.along,
          time: 0,
          length: 0.44,
          height: 74 * unit,
        };
        runner.squash.speed += 3.6;
      }
    }
    if (runner.hop) {
      const hop = runner.hop;
      hop.time += dt;
      // During a fast scroll the whole jump is carried along, so nobody drops out of view.
      const behind = goalAlong - mix(hop.from, hop.to, clamp(hop.time / hop.length)) - 150 * unit;
      if (behind > 0) {
        const slide = behind * (1 - Math.exp(-dt * 14));
        hop.from += slide;
        hop.to = Math.min(goalAlong, hop.to + slide);
      }
      const t = clamp(hop.time / hop.length);
      runner.along = mix(hop.from, hop.to, t);
      runner.air = 4 * t * (1 - t) * hop.height;
      const beforeX = runner.x;
      place(runner);
      const lean = clamp((runner.x - beforeX) / (dt * 420 * unit), -1, 1) * 0.6;
      runner.turn += (lean - runner.turn) * (1 - Math.exp(-dt * 12));
      if (t >= 1) {
        runner.hop = null;
        runner.air = 0;
        runner.squash.value = Math.min(runner.squash.value, 0.8);
        runner.squash.speed = -3.4;
      }
      return true;
    }
    runner.turn += -runner.turn * (1 - Math.exp(-dt * 7));
    if (Math.abs(runner.turn) < 0.01) {
      runner.turn = 0;
      return false;
    }
    return true;
  }

  function carry(parcel: Parcel, dt: number) {
    if (!parcel.owner) return false;
    let busy = false;
    const rest = new Vector3();
    let grow = 1;
    if (parcel.owner === 'finish') {
      // Three pieces become one result.
      const i = parcels.indexOf(parcel);
      rest.set(finish.x, bed() + 50 * unit, finish.y / SIN);
      grow = i === 0 ? 2.1 : 0;
    } else {
      const owner = runners.find((runner) => runner.id === parcel.owner)!;
      rest.copy(top(owner));
      rest.y =
        bed() + owner.air + (owner.height * owner.pose.scale.y + 24 + parcel.slot * 42) * unit;
      rest.z = owner.z - (owner.height * owner.pose.scale.y * 0.38 + parcel.slot * 14) * unit;
    }
    if (parcel.flight) {
      const flight = parcel.flight;
      flight.time += dt;
      const t = clamp((flight.time - flight.delay) / 0.62);
      parcel.mesh.position.lerpVectors(flight.from, rest, t);
      parcel.mesh.position.y += 4 * t * (1 - t) * 120 * unit;
      parcel.mesh.rotation.y = t * Math.PI;
      if (t >= 1) {
        parcel.flight = null;
        parcel.mesh.rotation.y = 0;
        parcel.size.speed -= 5;
        const owner = runners.find((runner) => runner.id === parcel.owner);
        if (owner) owner.squash.speed -= 5;
      }
      busy = true;
      if (parcel.owner === 'finish' && t < 0.92) grow = 1;
    } else parcel.mesh.position.copy(rest);
    busy = spring(parcel.size, grow, dt, 260, 15) || busy;
    const s = Math.max(0.001, parcel.size.value);
    parcel.mesh.visible = s > 0.02;
    parcel.mesh.scale.set(s * unit, s * unit, s * unit);
    return busy;
  }

  let last = 0;
  function tick(time: number) {
    frame = 0;
    if (disposed || document.hidden) return;
    if (needsLayout) layout();
    const near = root.getBoundingClientRect();
    if (near.bottom < -200 || near.top > innerHeight + 200) {
      last = 0;
      return;
    }
    const gap = last ? (time - last) / 1000 : 1 / 60;
    const dt = Math.min(0.04, gap);
    last = time;
    aim();
    const goalFront = front.reach(along(scrollY - pageTop() + innerHeight * 0.7));
    // Room past the end, so the followers reach it too.
    const ceiling = length.trunk + length.lane + (approved ? length.exit : 0) + 80 * unit;
    const want = Math.min(goalFront, ceiling);
    let busy = false;
    if (approved && nova.along >= length.trunk + length.lane - 6) front.reach(ceiling);
    if (Math.abs(want - shown) > 0.5) {
      shown = reduced.matches ? want : shown + (want - shown) * (1 - Math.exp(-dt * 12));
      busy = true;
    } else shown = want;
    const air = shown + 420 * unit;
    if (uFront.value !== air) {
      uFront.value = reduced.matches ? 1e6 : Math.max(uFront.value, air);
      shadowsDirty = true;
    }
    // Usage left is air left.
    const slack = clamp(1 - usage / 100) * 0.95;
    if (Math.abs(slack - ari.slack.value) > 0.002) {
      ari.slack.value += (slack - ari.slack.value) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 7));
      busy = true;
    } else ari.slack.value = slack;

    for (const runner of runners) busy = move(runner, dt) || busy;
    check(reduced.matches);
    for (const runner of runners)
      busy =
        draw(
          runner,
          dt,
          parcels.some((parcel) => parcel.owner === runner.id),
        ) || busy;
    sade.x = hub.x + 58 * unit;
    sade.z = hub.y / SIN - 92 * unit;
    busy = draw(sade, dt, !happened.has('planned')) || busy;
    goal.mesh.position.set(
      sade.x,
      bed() + (sade.height * sade.pose.scale.y + 46) * unit,
      sade.z - 30 * unit,
    );
    busy = spring(goal.size, happened.has('planned') ? 0 : 1, dt, 240, 18) || busy;
    goal.mesh.visible = goal.size.value > 0.02;
    goal.mesh.scale.setScalar(Math.max(0.001, goal.size.value) * 1.5 * unit);
    for (const parcel of parcels) busy = carry(parcel, dt) || busy;
    busy = spring(boomLift, approved ? 1.32 : 0, dt, 90, reduced.matches ? 40 : 7) || busy;
    if (boom) boom.rotation.z = boomLift.value;

    if (busy || shadowsDirty) renderer.shadowMap.needsUpdate = true;
    shadowsDirty = false;
    renderer.render(world, camera);

    for (const runner of runners) {
      const label = labels[runner.id];
      if (!label) continue;
      // A tag hides while someone stands in front of it.
      const covered = runners.some(
        (other) =>
          other !== runner &&
          Math.abs(other.x - runner.x) < 105 * unit &&
          other.z - runner.z > -2 &&
          other.z - runner.z < 190 * unit &&
          (other.z > runner.z || other.x > runner.x),
      );
      label.style.opacity = covered ? '0' : '1';
      label.style.transform = `translate3d(${runner.x.toFixed(1)}px, ${(runner.z * SIN + 16 * unit).toFixed(1)}px, 0) translate(-50%, 0)`;
    }
    host.dataset.front = String(Math.round(shown));
    host.dataset.busy = String(busy);

    // Drop resolution once if this computer cannot keep up.
    if (busy && gap < 0.25 && tier < 2) {
      slow.frames++;
      slow.time += gap;
      if (slow.frames >= 40) {
        if (slow.time / slow.frames > 0.026) {
          tier++;
          window0 = null;
        }
        slow.frames = slow.time = 0;
      }
    }
    if (busy || needsLayout) wake();
    else last = 0;
  }
  function wake() {
    if (!disposed && !frame && !document.hidden) frame = requestAnimationFrame(tick);
  }
  // A declaration, because dispose() can run before this line is reached.
  function scrolled() {
    wake();
  }
  function looked(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const base = root.getBoundingClientRect();
    pointer.x = event.clientX - base.left;
    pointer.y = event.clientY - base.top;
    wake();
  }
  function poke(id: AgentId) {
    const runner = runners.find((item) => item.id === id)!;
    if (!runner.hop && !reduced.matches) runner.cheer = 1;
    runner.squash.speed -= 4;
    wake();
  }
  function pressed(event: PointerEvent) {
    if ((event.target as Element)?.closest?.('a,button,input,label,[role="dialog"]')) return;
    const base = root.getBoundingClientRect();
    const x = event.clientX - base.left,
      y = event.clientY - base.top;
    for (const runner of runners) {
      const foot = runner.z * SIN;
      if (
        Math.abs(x - runner.x) < 46 * unit &&
        y < foot + 10 &&
        y > foot - (runner.height + 20) * unit * COS
      )
        poke(runner.id);
    }
  }

  try {
    const room = new RoomEnvironment();
    const pmrem = new PMREMGenerator(renderer);
    environment = pmrem.fromScene(room, 0.03);
    world.environment = environment.texture;
    room.dispose();
    pmrem.dispose();
    await breathe();
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    host.append(canvas);
    layout();
    aim();
    await renderer.compileAsync(world, camera);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    // Draw everything once behind the loader, so nothing is uploaded in the middle of a scroll.
    const skipped: Object3D[] = [];
    world.traverse((object) => {
      if (object.frustumCulled) skipped.push(object);
      object.frustumCulled = false;
    });
    const hidden = [goal, ...parcels].filter(({ mesh }) => !mesh.visible);
    for (const { mesh } of hidden) mesh.visible = true;
    renderer.shadowMap.needsUpdate = true;
    renderer.render(world, camera);
    for (const { mesh } of hidden) mesh.visible = false;
    for (const object of skipped) object.frustumCulled = true;
    canvas.addEventListener('webglcontextlost', lost);
    addEventListener('scroll', scrolled, { passive: true });
    addEventListener('pointermove', looked, { passive: true });
    addEventListener('pointerdown', pressed);
    document.addEventListener('visibilitychange', wake);
    reduced.addEventListener('change', wake);
    observer.observe(root);
    tick(performance.now());
    return {
      approve() {
        approved = true;
        wake();
      },
      setUsage(percent) {
        usage = percent;
        wake();
      },
      poke,
      regoal() {
        sade.squash.speed -= 6;
        if (!happened.has('planned')) goal.size.speed += 7;
        for (const parcel of parcels) if (parcel.owner) parcel.size.speed += 7;
        wake();
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
