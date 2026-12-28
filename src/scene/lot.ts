import * as THREE from 'three';
import type { Plan } from '../model/types.ts';
import type { Materials } from './materials.ts';
import { box, boxGeo, mesh } from './shapes.ts';
import { textures } from './textures.ts';

export function buildLot(plan: Plan, M: Materials) {
  const g = new THREE.Group(),
    lot = plan.property,
    W = lot.lotWidth,
    D = lot.lotDepth,
    x0 = -W / 2,
    front = D / 2;
  const flat = (mat: THREE.Material, ax: number, bx: number, az: number, bz: number, y: number) => {
    const m = mesh(g, boxGeo(ax, bx, y - 0.02, y, az, bz), mat, { cast: false });
    return m;
  };
  const grass = new THREE.MeshStandardMaterial({ map: textures.grass(), roughness: 1 });
  const far = new THREE.MeshStandardMaterial({ map: textures.grass(), color: '#dfe3d6', roughness: 1 });
  const ground = new THREE.PlaneGeometry(400, 400);
  ground.rotateX(-Math.PI / 2);
  const uv = ground.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 400, uv.getY(i) * 400);
  mesh(g, ground, far, { cast: false }).position.y = -0.03;
  flat(grass, x0, -x0, -front, front, 0);
  flat(
    new THREE.MeshStandardMaterial({ color: '#5c6064', roughness: 0.95 }),
    -200,
    200,
    front + 4.2,
    front + 11.8,
    0.0,
  );
  flat(M.concrete, -200, 200, front + 1.2, front + 2.7, 0.012);
  const dw = lot.driveway;
  if (dw.width > 0) {
    const cx = dw.x + dw.width / 2,
      hit = plan.house.sections.filter((s) => cx > s.x && cx < s.x + s.width).map((s) => s.z);
    flat(
      new THREE.MeshStandardMaterial({ color: '#83868a', roughness: 0.95 }),
      x0 + dw.x,
      x0 + dw.x + dw.width,
      front - (hit.length ? Math.min(...hit) : D / 2),
      front + 4.2,
      0.016,
    );
  }
  if (lot.fence) {
    const mat = new THREE.MeshStandardMaterial({ color: '#b79a78', map: textures.board(), roughness: 0.9 });
    const start = front - Math.max(...plan.house.sections.filter((s) => !s.detached).map((s) => s.z + s.depth)) + 1;
    box(g, mat, x0, -x0, 0, 1.6, -front, -front + 0.05);
    box(g, mat, x0, x0 + 0.05, 0, 1.6, -front, start);
    box(g, mat, -x0 - 0.05, -x0, 0, 1.6, -front, start);
  }
  const trunk = new THREE.MeshStandardMaterial({ color: '#75604c' }),
    green = ['#66844f', '#567a4c', '#7a9458'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }),
    );
  [
    [-W / 2 - 5, -D / 2 - 5, 1.2],
    [W / 2 + 4, -D / 2 - 7, 1.5],
    [W * 0.1, -D / 2 - 10, 1.3],
    [-W / 2 - 9, 2, 1.1],
    [W / 2 + 9, -4, 1.3],
    [-W / 2 - 6, D / 2 + 16, 1.2],
    [W / 2 + 8, D / 2 + 18, 1.4],
  ].forEach(([x, z, s], i) => {
    const t = new THREE.CylinderGeometry(0.14 * s, 0.2 * s, 2.4 * s, 8);
    t.translate(x, 1.2 * s, z);
    mesh(g, t, trunk);
    for (const [a, b, c, r] of [
      [0, 3.6, 0, 1.6],
      [0.9, 3, 0.4, 1.1],
      [-0.8, 3.2, -0.5, 1.2],
      [0.1, 4.6, -0.2, 1.1],
    ]) {
      const q = new THREE.IcosahedronGeometry(r * s, 1);
      q.translate(x + a * s, b * s, z + c * s);
      mesh(g, q, green[i % 3]);
    }
  });
  return g;
}
