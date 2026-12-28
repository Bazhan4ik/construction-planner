import * as THREE from 'three';
import type { Plan, Section, Wall } from '../model/types.ts';
import { wallFrame } from '../model/geometry.ts';

// Small helpers for building solids out of flat faces.

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const UP = V(0, 1, 0);

/** Flat convex faces with texture coordinates in metres. */
function facesGeometry(faces: { pts: THREE.Vector3[]; n: THREE.Vector3 }[]) {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (const { pts, n } of faces) {
    const u = Math.abs(n.y) > 0.999 ? V(1, 0, 0) : new THREE.Vector3().crossVectors(UP, n).normalize();
    const v = new THREE.Vector3().crossVectors(n, u);
    const base = pos.length / 3;
    for (const p of pts) {
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(p.dot(u), p.dot(v));
    }
    const flip = new THREE.Vector3().crossVectors(pts[1].clone().sub(pts[0]), pts[2].clone().sub(pts[0])).dot(n) < 0;
    for (let i = 1; i < pts.length - 1; i++)
      idx.push(...(flip ? [base, base + i + 1, base + i] : [base, base + i, base + i + 1]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
/** A convex polygon pushed along `by` into a solid. */
export function prism(pts: THREE.Vector3[], by: THREE.Vector3) {
  const far = pts.map((p) => p.clone().add(by));
  const centre = [...pts, ...far].reduce((a, p) => a.add(p), V(0, 0, 0)).divideScalar(pts.length * 2);
  const raw = [
    pts,
    far,
    ...pts.map((p, i) => {
      const j = (i + 1) % pts.length;
      return [p, pts[j], far[j], far[i]];
    }),
  ];
  const faces = [];
  for (const f of raw) {
    const n = new THREE.Vector3().crossVectors(f[1].clone().sub(f[0]), f[2].clone().sub(f[0]));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize();
    if (n.dot(f[0].clone().sub(centre)) < 0) n.negate();
    faces.push({ pts: f, n });
  }
  return facesGeometry(faces);
}
export const boxGeo = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
  prism([V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1)], V(0, y1 - y0, 0));

export interface MeshOptions {
  cast?: boolean;
  receive?: boolean;
}
export function mesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  { cast = true, receive = true }: MeshOptions = {},
) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}
export const box = (
  parent: THREE.Object3D,
  mat: THREE.Material,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  opt?: MeshOptions,
) =>
  x1 - x0 > 1e-4 && y1 - y0 > 1e-4 && z1 - z0 > 1e-4 ? mesh(parent, boxGeo(x0, x1, y0, y1, z0, z1), mat, opt) : null;

export function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if ((o as THREE.Sprite).isSprite || o.userData.ownMaterial) {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  });
  for (const m of g.userData.materials ?? []) m.dispose();
  g.removeFromParent();
}

const ANGLE: Record<Wall, number> = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };

/** Group whose local axes follow a wall: x along it, y up, z outward. */
export function wallGroup(plan: Plan, section: Section, wall: Wall) {
  const f = wallFrame(section, wall),
    g = new THREE.Group();
  g.position.set(f.origin[0] - plan.property.lotWidth / 2, 0, plan.property.lotDepth / 2 - f.origin[1]);
  g.rotation.y = ANGLE[wall];
  return g;
}
