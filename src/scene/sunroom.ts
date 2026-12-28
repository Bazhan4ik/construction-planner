import * as THREE from 'three';
import type { Plan, RoomWall } from '../model/types.ts';
import type { Geo } from '../model/geometry.ts';
import type { Materials } from './materials.ts';
import { type MeshOptions, V, box, mesh, prism, wallGroup } from './shapes.ts';

export function buildSunroom(plan: Plan, geo: Geo, M: Materials) {
  const sr = plan.sunroom,
    w = sr.width,
    p = sr.projection,
    h = sr.wallHeight,
    fy = sr.floorHeight,
    k = sr.kneeWall,
    o = sr.overhang;
  const g = wallGroup(plan, geo.host, sr.wall);
  const room = new THREE.Group();
  room.position.x = sr.offset;
  g.add(room);
  const T = 0.09,
    slope = geo.slope,
    glassRoof = ['glass', 'polycarbonate'].includes(sr.roofMaterial);

  // Base
  const raised = ['piers', 'helical'].includes(sr.foundation) && fy > 0.25;
  if (raised) {
    box(room, M.wood, 0, w, fy - 0.27, fy - 0.03, 0, p);
    const n = Math.ceil(w / 1.83 - 1e-6) + 1,
      rows = p > 3.7 ? [p / 2, p - 0.2] : [p - 0.2];
    for (const z of rows)
      for (let i = 0; i < n; i++) {
        const r = sr.foundation === 'helical' ? 0.05 : 0.152;
        const c = new THREE.CylinderGeometry(r, r, fy - 0.27, 20);
        c.translate(0.18 + ((w - 0.36) * i) / (n - 1), (fy - 0.27) / 2, z);
        mesh(room, c, sr.foundation === 'helical' ? M.dark : M.concrete);
      }
  } else box(room, M.concrete, 0, w, 0, fy - 0.03, 0, p);
  box(room, M.floor, 0, w, fy - 0.03, fy, 0, p);

  // Three walls, each drawn in its own frame: x runs left to right from outside, z = 0 is the outside face.
  const yaw: Record<RoomWall, number> = { outer: 0, left: -Math.PI / 2, right: Math.PI / 2 },
    at: Record<RoomWall, [number, number]> = { outer: [0, p], left: [0, 0], right: [w, p] };
  for (const name of ['outer', 'left', 'right'] as const) {
    const info = geo.walls[name];
    const wg = new THREE.Group();
    wg.rotation.y = yaw[name];
    wg.position.set(at[name][0], fy, at[name][1]);
    room.add(wg);
    const L = info.length,
      hasDoor = info.doorWidth > 0;
    const d0 = hasDoor ? Math.min(Math.max(0, sr.door.offset), L - info.doorWidth) : L,
      d1 = hasDoor ? d0 + info.doorWidth : L;
    const parts = hasDoor
      ? [
          [0, d0],
          [d1, L],
        ]
      : [[0, L]];
    // Height of the roof above the wall top at a distance along this wall.
    const extra = (x: number) =>
      sr.roof === 'gable'
        ? name === 'outer'
          ? (w / 2 - Math.abs(x - w / 2)) * slope
          : 0
        : name === 'outer'
          ? 0
          : (name === 'left' ? p - x : x) * slope;
    const upper = (x0: number, x1: number, mat: THREE.Material, z0: number, z1: number, opt?: MeshOptions) => {
      const cuts = [x0, ...(sr.roof === 'gable' && name === 'outer' && x0 < w / 2 && x1 > w / 2 ? [w / 2] : []), x1];
      for (let i = 1; i < cuts.length; i++) {
        const [a, b] = [cuts[i - 1], cuts[i]],
          [ea, eb] = [extra(a), extra(b)];
        if (Math.max(ea, eb) < 0.02) continue;
        const pts = [V(a, h, z0), V(b, h, z0)];
        if (eb > 1e-3) pts.push(V(b, h + eb, z0));
        if (ea > 1e-3) pts.push(V(a, h + ea, z0));
        mesh(wg, prism(pts, V(0, 0, z1 - z0)), mat, opt);
      }
    };
    const Z = name === 'outer' ? 0 : 0.012; // side siding laps over the corner posts, so no two faces share a plane
    if (info.glazed) box(wg, M.frame, 0, L, h - 0.14, h, -T, 0); // header
    const clear = { cast: false, receive: false };
    for (const [a, b] of parts) {
      const len = b - a;
      if (len < 0.02) continue;
      if (info.glazed) {
        box(wg, M.siding, a, b, 0, k, -T, Z);
        box(wg, M.frame, a, b, k, k + 0.06, -T - 0.02, 0.03);
        const n = Math.max(1, Math.round(len));
        for (let i = 0; i <= n; i++) {
          const x = Math.min(b - 0.07, Math.max(a, a + (len * i) / n - 0.035));
          box(wg, M.frame, x, x + 0.07, k, h, -T, 0.01);
        }
        box(wg, M.glass, a, b, k, h - 0.14, -0.05, -0.04, clear);
      } else if (info.pane && len >= info.pane.width + 0.2 && len === Math.max(...parts.map((q) => q[1] - q[0]))) {
        const q = info.pane,
          x0 = a + (len - q.width) / 2,
          x1 = x0 + q.width,
          y1 = q.sill + q.height;
        box(wg, M.siding, a, x0, 0, h, -T, Z);
        box(wg, M.siding, x1, b, 0, h, -T, Z);
        box(wg, M.siding, x0, x1, 0, q.sill, -T, Z);
        box(wg, M.siding, x0, x1, y1, h, -T, Z);
        box(wg, M.glass, x0, x1, q.sill, y1, -0.05, -0.04, clear);
        for (const [e0, e1, f0, f1] of [
          [x0 - 0.06, x0, q.sill - 0.06, y1 + 0.06],
          [x1, x1 + 0.06, q.sill - 0.06, y1 + 0.06],
          [x0, x1, y1, y1 + 0.06],
          [x0, x1, q.sill - 0.06, q.sill],
          [(x0 + x1) / 2 - 0.02, (x0 + x1) / 2 + 0.02, q.sill, y1],
        ])
          box(wg, M.frame, e0, e1, f0, f1, -T - 0.01, 0.02);
      } else box(wg, M.siding, a, b, 0, h, -T, Z);
    }
    if (hasDoor) {
      const dh = geo.doorHeight,
        mid = (d0 + d1) / 2;
      for (const x of [d0, d1 - 0.07]) box(wg, M.frame, x, x + 0.07, 0, h, -T, 0.02);
      box(wg, M.frame, d0, d1, dh, dh + 0.07, -T, 0.02);
      box(wg, M.frame, mid - 0.04, mid + 0.04, 0, dh, -T, 0.01);
      box(wg, M.frame, d0, d1, 0, 0.05, -T, 0.02);
      box(wg, M.glass, d0, d1, 0.05, dh, -0.05, -0.04, clear);
      if (h - 0.14 > dh + 0.07) box(wg, info.glazed ? M.glass : M.siding, d0, d1, dh + 0.07, h - 0.14, -0.05, -0.04);
      box(wg, M.dark, mid + 0.07, mid + 0.1, 0.9, 1.15, 0, 0.05);
      steps(wg, d0);
    }
    upper(
      0,
      L,
      info.glazed ? M.glass : M.siding,
      info.glazed ? -T * 0.7 : -T,
      info.glazed ? -T * 0.3 : Z,
      info.glazed ? clear : undefined,
    );
    if (info.glazed && geo.rise > 0.25) {
      const n = Math.max(1, Math.round(L));
      for (let i = 0; i < n; i++) {
        const x = (L * i) / n - 0.03;
        if (x > 0 && extra(x) > 0.05) upper(x, x + 0.06, M.frame, -T, 0.01);
      }
    }
  }

  // Outside steps
  function steps(wg: THREE.Group, d0: number) {
    const s = geo.steps;
    if (!s.risers) return;
    const x0 = d0,
      x1 = d0 + s.width,
      mat = sr.foundation === 'frostwall' || sr.foundation === 'slab' ? M.concrete : M.wood;
    const y = (i: number) => -i * s.rise; // heights relative to the room floor
    let z = 0;
    if (s.landing) {
      box(wg, mat, x0, x1, y(1) * 0 - 0.12, -0.02, 0.02, s.landing);
      for (const x of [x0 + 0.05, x1 - 0.13]) box(wg, mat, x, x + 0.08, -fy, -0.12, s.landing - 0.13, s.landing - 0.05);
      z = s.landing;
    }
    for (let i = 1; i < s.risers; i++) {
      box(wg, mat, x0, x1, y(i) - 0.05, y(i), z, z + s.run + 0.02);
      box(wg, mat, x0, x1, -fy, y(i) - 0.05, z + 0.01, z + 0.03);
      z += s.run;
    }
    if (s.risers === 1) box(wg, M.concrete, x0, x1, -fy, -fy + 0.05, 0.02, 0.4);
    if (sr.guards && s.risers > 1)
      for (const x of [x0, x1 - 0.05]) {
        const rail = 0.95,
          end = s.landing;
        for (let zz = 0.05; zz < end; zz += 0.11)
          box(wg, M.frame, x + 0.015, x + 0.035, -0.02, rail, zz, zz + 0.02, { receive: false });
        box(wg, M.frame, x, x + 0.05, rail, rail + 0.05, 0.03, end);
        box(wg, M.frame, x, x + 0.05, -0.02, rail + 0.05, end - 0.05, end);
        const down = y(s.risers - 1),
          zEnd = end + (s.risers - 1) * s.run;
        if (zEnd > end) {
          mesh(
            wg,
            prism(
              [V(x, rail, end), V(x, rail + 0.05, end), V(x, rail + 0.05 + down, zEnd), V(x, rail + down, zEnd)],
              V(0.05, 0, 0),
            ),
            M.frame,
          );
          box(wg, M.frame, x, x + 0.05, -fy, rail + down + 0.04, zEnd - 0.05, zEnd);
        }
      }
  }

  // Roof
  const t = 0.14,
    up = V(0, t, 0),
    y = fy + h,
    mat = glassRoof ? M.roofGlass : M.srRoof;
  const slabs: THREE.Vector3[][] = [];
  if (sr.roof === 'gable') {
    const yr = y + (w / 2) * slope,
      ye = y - o * slope;
    slabs.push(
      [V(w / 2, yr, 0), V(w / 2, yr, p + o), V(-o, ye, p + o), V(-o, ye, 0)],
      [V(w / 2, yr, 0), V(w / 2, yr, p + o), V(w + o, ye, p + o), V(w + o, ye, 0)],
    );
    box(room, M.frame, w / 2 - 0.05, w / 2 + 0.05, yr - 0.14, yr, 0, p);
  } else
    slabs.push([
      V(-o, y + p * slope, 0),
      V(w + o, y + p * slope, 0),
      V(w + o, y - o * slope, p + o),
      V(-o, y - o * slope, p + o),
    ]);
  for (const s of slabs)
    mesh(room, prism(s, glassRoof ? V(0, 0.03, 0) : up), mat, {
      cast: !glassRoof || sr.roofMaterial === 'polycarbonate',
    });
  // Rafters
  const rafter = (x: number, z0: number, z1: number, f: (z: number) => number) => {
    const q = [
      V(x - 0.03, f(z0), z0),
      V(x - 0.03, f(z1), z1),
      V(x - 0.03, f(z1) - 0.11, z1),
      V(x - 0.03, f(z0) - 0.11, z0),
    ];
    mesh(room, prism(q, V(0.06, 0, 0)), M.frame);
  };
  if (sr.roof !== 'gable') {
    const n = Math.max(1, Math.round(w));
    for (let i = 0; i <= n; i++)
      rafter(Math.min(w - 0.03, Math.max(0.03, (w * i) / n)), 0, p, (z) => y + (p - z) * slope);
  } else if (glassRoof) {
    const n = Math.max(1, Math.round(p));
    for (let i = 0; i <= n; i++)
      for (const sgn of [-1, 1]) {
        const z = (p * i) / n;
        mesh(
          room,
          prism(
            [
              V(w / 2, y + (w / 2) * slope, z),
              V(w / 2 + (sgn * w) / 2, y, z),
              V(w / 2 + (sgn * w) / 2, y - 0.08, z),
              V(w / 2, y + (w / 2) * slope - 0.1, z),
            ],
            V(0, 0, 0.05),
          ),
          M.frame,
        );
      }
  }
  // Eavestroughs
  const gy = y - o * slope;
  if (sr.roof === 'gable') {
    box(room, M.frame, -o - 0.1, -o, gy + 0.02, gy + 0.13, 0, p + o);
    box(room, M.frame, w + o, w + o + 0.1, gy + 0.02, gy + 0.13, 0, p + o);
  } else box(room, M.frame, -o, w + o, gy + 0.02, gy + 0.13, p + o, p + o + 0.1);

  if (sr.furniture && w > 2.6 && p > 2.2) furnish(room, w, p, fy, M);
  return g;
}

function furnish(room: THREE.Group, w: number, p: number, y: number, M: Materials) {
  const B = (m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    box(room, m, x0, x1, y + y0, y + y1, z0, z1);
  const len = Math.min(2, p - 0.9),
    z = 0.45;
  B(M.cloth, 0.25, 1.1, 0.12, 0.42, z, z + len);
  B(M.cloth, 0.25, 0.45, 0.42, 0.82, z, z + len);
  B(M.cloth, 0.25, 1.1, 0.42, 0.58, z, z + 0.16);
  B(M.cloth, 0.25, 1.1, 0.42, 0.58, z + len - 0.16, z + len);
  B(M.cushion, 0.45, 0.6, 0.42, 0.78, z + 0.25, z + 0.65);
  if (w > 3.2) {
    B(M.wood, 1.5, 2.05, 0.36, 0.41, z + len / 2 - 0.45, z + len / 2 + 0.45);
    for (const x of [1.53, 1.97])
      for (const q of [-0.4, 0.35]) B(M.dark, x, x + 0.05, 0, 0.36, z + len / 2 + q, z + len / 2 + q + 0.05);
  }
  const pot = new THREE.CylinderGeometry(0.19, 0.14, 0.36, 18);
  pot.translate(w - 0.42, y + 0.18, p - 0.45);
  mesh(room, pot, M.pot);
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.SphereGeometry(0.13, 8, 6);
    leaf.scale(1, 1.7, 0.45);
    leaf.rotateZ(0.6);
    leaf.rotateY(i * 2.4);
    leaf.translate(w - 0.42 + Math.cos(i * 2.4) * 0.16, y + 0.55 + i * 0.07, p - 0.45 + Math.sin(i * 2.4) * 0.16);
    mesh(room, leaf, M.leaf);
  }
}
