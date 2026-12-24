import {
  BufferGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  TorusGeometry,
} from 'three';
import { blend, box, frontOf, inflate, sphere, taper, welded, type Field } from './balloons';

export type AgentId = 'ari' | 'nova' | 'sol';
export const INK = 0x171619;
export const LIME = 0xc8f53c;
export const LILAC = 0xa88bfa;
export const PEARL = 0xf4f0fb;

type Shape = {
  colour: number;
  eyes: number;
  body: Field;
  height: number;
  shoulder: [number, number];
  eye: { x: number; y: number; size: number };
  ring?: number;
};
const shapes: Record<AgentId | 'sade', Shape> = {
  // A plump cushion with two bobbles.
  ari: {
    colour: LIME,
    eyes: INK,
    body: blend(
      16,
      box(0, 58, 0, 39, 37, 29, 27),
      taper([-19, 90, 0], [-25, 112, 0], 7, 9),
      taper([19, 90, 0], [25, 112, 0], 7, 9),
    ),
    height: 122,
    shoulder: [35, 58],
    eye: { x: 14, y: 66, size: 6.2 },
  },
  // Round, with pointed ears.
  nova: {
    colour: PEARL,
    eyes: INK,
    body: blend(
      18,
      sphere(0, 58, 0, 37),
      taper([-20, 84, 0], [-35, 112, 0], 14, 5),
      taper([20, 84, 0], [35, 112, 0], 14, 5),
    ),
    height: 118,
    shoulder: [34, 56],
    eye: { x: 14, y: 64, size: 6.2 },
  },
  // Tall, wearing a swim ring.
  sol: {
    colour: LILAC,
    eyes: INK,
    body: blend(14, taper([0, 46, 0], [0, 112, 0], 30, 24)),
    height: 138,
    shoulder: [28, 80],
    eye: { x: 11, y: 104, size: 6 },
    ring: LIME,
  },
  // The coordinator: larger, with a three-part crest.
  sade: {
    colour: 0x24212b,
    eyes: LIME,
    body: blend(
      24,
      sphere(0, 58, 0, 50),
      sphere(0, 116, 0, 35),
      taper([0, 140, 0], [0, 166, 0], 10, 11),
      taper([-16, 136, 0], [-32, 156, 0], 9, 10),
      taper([16, 136, 0], [32, 156, 0], 9, 10),
    ),
    height: 176,
    shoulder: [40, 82],
    eye: { x: 13, y: 120, size: 6.4 },
  },
};

/**
 * Smoothed normals can point away from the camera at an outline, which draws a dark hairline
 * around every balloon. Bend them back until they face the viewer.
 */
export function faceViewer(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    `#include <normal_fragment_begin>
vec3 toViewer = normalize(vViewPosition);
if (isOrthographic) toViewer = vec3(0.0, 0.0, 1.0);
float facing = dot(normal, toViewer);
if (facing < 0.2) normal = normalize(normal + toViewer * (0.2 - facing));
nonPerturbedNormal = normal;`,
  );
}

export type Figure = {
  root: Group;
  pose: Group;
  arms: [Group, Group];
  legs: [Mesh, Mesh];
  eyes: Group;
  /** 0 is full of air, 1 is empty. */
  slack: { value: number };
  height: number;
};

/** Builds the balloon characters. Geometry and materials are handed back for disposal. */
export function createFigures(
  keep: <T extends BufferGeometry>(geometry: T) => T,
  materials: Set<{ dispose: () => void }>,
) {
  const latex = (colour: number, slack = { value: 0 }) => {
    const material = new MeshPhysicalMaterial({
      color: colour,
      roughness: 0.24,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
    });
    material.onBeforeCompile = (shader) => {
      faceViewer(shader);
      shader.uniforms.uSlack = slack;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uSlack;
float crease(vec3 p) { return sin(p.x * 0.11 + p.y * 0.17) * sin(p.y * 0.13 - p.x * 0.09 + p.z * 0.1); }`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 objectNormal = normal;
if (uSlack > 0.0) {
  float e = 1.0;
  vec3 slope = vec3(crease(position + vec3(e, 0, 0)), crease(position + vec3(0, e, 0)), crease(position + vec3(0, 0, e))) - crease(position);
  objectNormal = normalize(normal + slope * uSlack * 2.4);
}`,
        )
        .replace(
          '#include <begin_vertex>',
          'vec3 transformed = position - normal * uSlack * (3.0 + 3.0 * crease(position));',
        );
    };
    materials.add(material);
    return material;
  };

  const armShape = keep(
    inflate(
      welded(taper([0, 0, 0], [0, -24, 0], 9, 11.5), -12, 9, 0.9),
      { min: [-15, -40, -15], max: [15, 14, 15] },
      2,
    ),
  );
  const legShape = keep(
    inflate(
      blend(8, taper([0, 0, 0], [0, -16, 0], 11, 12), taper([0, -17, 2], [0, -18, 10], 11, 10)),
      { min: [-16, -34, -16], max: [16, 16, 24] },
      2.2,
    ),
  );
  const eyeShape = keep(new SphereGeometry(1, 18, 14));
  function make(id: AgentId | 'sade'): Figure {
    const figure = shapes[id];
    const slack = { value: 0 };
    const skin = latex(figure.colour, slack);
    const wide = id === 'sade' ? 60 : 52;
    const group = new Group(),
      pose = new Group();
    group.add(pose);
    const body = new Mesh(
      keep(
        inflate(
          welded(figure.body, figure.height * 0.48),
          { min: [-wide, 2, -wide], max: [wide, figure.height + 10, wide] },
          2.4,
        ),
      ),
      skin,
    );
    pose.add(body);
    const arms = [-1, 1].map((side) => {
      const pivot = new Group();
      pivot.position.set(side * figure.shoulder[0], figure.shoulder[1], 4);
      pivot.add(new Mesh(armShape, skin));
      pose.add(pivot);
      return pivot;
    }) as unknown as [Group, Group];
    const legs = [-1, 1].map((side) => {
      const leg = new Mesh(legShape, skin);
      leg.position.set(side * 17, 28, 2);
      group.add(leg);
      return leg;
    }) as unknown as [Mesh, Mesh];
    const eyes = new Group();
    const eyeSkin = latex(figure.eyes);
    for (const side of [-1, 1]) {
      const eye = new Mesh(eyeShape, eyeSkin);
      const x = side * figure.eye.x;
      eye.scale.set(figure.eye.size, figure.eye.size * 1.45, 3.4);
      eye.position.set(x, figure.eye.y, frontOf(figure.body, x, figure.eye.y) + 0.4);
      eyes.add(eye);
    }
    pose.add(eyes);
    if (figure.ring) {
      const ring = new Mesh(keep(new TorusGeometry(35, 11.5, 18, 48)), latex(figure.ring));
      ring.rotation.x = Math.PI / 2 - 0.12;
      ring.position.y = 48;
      ring.scale.z = 0.95;
      pose.add(ring);
    }
    group.traverse((object) => {
      if (object instanceof Mesh && object.parent !== eyes) object.castShadow = true;
    });
    body.receiveShadow = true;
    return { root: group, pose, arms, legs, eyes, slack, height: figure.height };
  }
  return { latex, make };
}
