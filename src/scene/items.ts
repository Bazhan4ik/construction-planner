import * as THREE from 'three';
import type { Detail, DoorGlass, House, Item, ItemList, Opening, Plan, Porch, Section } from '../model/types.ts';
import {
  ENTRY,
  type PlacedPorch,
  entryParts,
  onRoof,
  placePorch,
  roofShape,
  roofTop,
  roofedOver,
  topRoof,
} from '../model/geometry.ts';
import type { Materials } from './materials.ts';
import { UP, V, box, mesh, prism, wallGroup } from './shapes.ts';

/** Everything placed on the house is built one at a time, so the editor can show, hide and move it on its own. `step` adds a plain step below a door. */
export function buildItem(plan: Plan, M: Materials, list: ItemList, item: Item, { step = false } = {}): THREE.Group {
  const { house, property: lot } = plan,
    s = house.sections.find((q) => q.id === item.section)!;
  if (list === 'details' && (onRoof(item as Detail) || (item as Detail).type === 'peakCap')) {
    const g = new THREE.Group();
    roofDetail(g, item as Detail, house, s, (x, y, z) => V(x - lot.lotWidth / 2, y, lot.lotDepth / 2 - z), M);
    return g;
  }
  const g = wallGroup(plan, s, item.wall);
  if (list === 'openings') opening(g, item as Opening, house.floorHeight, M, step);
  else if (list === 'details') wallDetail(g, item as Detail, M);
  else {
    const p = placePorch(house, item as Porch),
      inner = new THREE.Group();
    inner.position.x = p.offset;
    g.add(inner);
    porch(inner, p, M);
  }
  return g;
}

/** Skylights and vents: a low box lying on the roof. The dark patch at the top of a gable is a detail too. */
function roofDetail(
  group: THREE.Group,
  d: Detail,
  house: House,
  s: Section,
  at: (x: number, y: number, z: number) => THREE.Vector3,
  M: Materials,
) {
  const roof = roofShape(house, s);
  if (d.type === 'skylight' || d.type === 'vent') {
    // A new roof covers the skylights under it, while a vent pipe is carried up through it.
    if (d.type === 'skylight' && roofedOver(house, d)) return;
    const cx = s.x + d.x + d.width / 2,
      cz = s.z + d.z + d.depth / 2,
      own = s.detached ? null : topRoof(house, cx, cz),
      top = own && own.y > -Infinity ? own.top : roofTop(house, s);
    const height = (x: number, z: number) => {
      const y = top(x, z);
      return y > -Infinity ? y : roof.at(x, z);
    };
    const x0 = s.x + d.x,
      x1 = x0 + d.width,
      z0 = s.z + d.z,
      z1 = z0 + d.depth,
      up = d.type === 'skylight' ? 0.11 : 0.14,
      m = 0.045;
    const lid = (i: number, h: number) =>
      [
        [x0 + i, z0 + i],
        [x1 - i, z0 + i],
        [x1 - i, z1 - i],
        [x0 + i, z1 - i],
      ].map(([x, z]) => at(x, height(x, z) + h, z));
    mesh(group, prism(lid(0, -0.02), V(0, up + 0.02, 0)), M.black);
    if (d.type === 'skylight') {
      mesh(group, prism(lid(0.012, up), V(0, 0.012, 0)), M.metal);
      mesh(group, prism(lid(m, up + 0.012), V(0, 0.008, 0)), M.skylight);
    }
  } else if (d.type === 'peakCap' && s.roof === 'gable' && s.ridge === 'front') {
    const y = roof.peak - 0.15,
      low = roof.peak - 0.19 - (d.width / 2) * roof.k,
      half = (y - low) / roof.k,
      z = s.z - 0.012;
    mesh(
      group,
      prism([at(roof.mid - half, low, z), at(roof.mid + half, low, z), at(roof.mid, y, z)], V(0, 0, -0.02)),
      M.fascia,
    );
  }
}

/** Things fixed to a wall. x runs along the wall, heights are above the ground, z points outward. */
function wallDetail(g: THREE.Group, d: Detail, M: Materials) {
  const x = d.offset,
    y = d.height;
  const pipe = (mat: THREE.Material, r: number, a: THREE.Vector3, b: THREE.Vector3) => {
    const c = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 14);
    c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()));
    c.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    mesh(g, c, mat);
  };
  if (d.type === 'meter') {
    // power meter, its pipe up through the roof, and the pipe along the bottom of the wall
    box(g, M.metal, x - 0.18, x + 0.18, y - 0.25, y + 0.25, 0, 0.13);
    pipe(M.metal, 0.09, V(x + 0.03, y + 0.03, 0.13), V(x + 0.03, y + 0.03, 0.22));
    pipe(M.pane, 0.075, V(x + 0.03, y + 0.03, 0.22), V(x + 0.03, y + 0.03, 0.25));
    if (d.top > y) {
      pipe(M.metal, 0.035, V(x, y + 0.25, 0.09), V(x, d.top, 0.09));
      pipe(M.metal, 0.05, V(x, d.top - 0.06, 0.09), V(x, d.top + 0.03, 0.2));
    }
    if (d.run) {
      const yb = y - d.depth; // the low pipe sits `depth` below the middle of the meter
      pipe(M.metal, 0.03, V(x, y - 0.25, 0.05), V(x, yb, 0.05));
      pipe(M.metal, 0.03, V(x, yb, 0.05), V(x + d.run, yb, 0.05));
    }
  } else if (d.type === 'wallVent') {
    // hood with slats, for a fan or dryer
    const h = d.width / 2;
    box(g, M.trim, x - h, x + h, y - h, y + h, 0, 0.025);
    box(g, M.trim, x - h + 0.015, x + h - 0.015, y + h - 0.035, y + h - 0.01, 0.025, 0.09);
    for (let i = 0; i < 4; i++) {
      const b = y - h + 0.025 + (i * (2 * h - 0.07)) / 4;
      box(g, M.metal, x - h + 0.02, x + h - 0.02, b, b + (2 * h - 0.07) / 4 - 0.012, 0.025, 0.045);
    }
  } else if (d.type === 'lamp') {
    // barn light
    pipe(M.black, 0.06, V(x, y + 0.05, 0), V(x, y + 0.05, 0.03));
    pipe(M.black, 0.012, V(x, y + 0.05, 0.02), V(x, y + 0.16, 0.12));
    pipe(M.black, 0.012, V(x, y + 0.16, 0.12), V(x, y + 0.06, 0.2));
    const c = new THREE.CylinderGeometry(0.03, 0.13, 0.12, 20, 1, true);
    c.translate(x, y, 0.2);
    mesh(g, c, M.black);
  } else if (d.type === 'downspout') {
    box(g, M.black, x - 0.04, x + 0.04, 0.15, d.top, 0.015, 0.08);
    box(g, M.black, x - 0.04, x + 0.04, 0.05, 0.15, 0.015, 0.35);
  } else if (d.type === 'number') {
    // house numbers, each one hung a little lower than the last
    [...d.text].slice(0, 6).forEach((ch, i) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const q = c.getContext('2d')!;
      q.font = '900 150px Rockwell, "Roboto Slab", Georgia, serif';
      q.textAlign = 'center';
      q.textBaseline = 'alphabetic';
      q.fillStyle = '#15181a';
      q.fillText(ch, 64, 116);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(0.22, 0.22),
        new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6 }),
      );
      m.position.set(x + i * 0.19, y - i * 0.11, 0.03);
      m.userData.ownMaterial = true;
      g.add(m);
    });
  }
}

/** An existing porch: slab or deck, steps, and railings along the open edges. Same axes as wallDetail, starting at the porch's left end. */
function porch(g: THREE.Group, p: PlacedPorch, M: Materials) {
  const { width: w, depth: d, height: h, risers: n, stepRun: run } = p,
    wood = p.material === 'wood',
    mat = wood ? M.deck : M.porch;
  const s0 = p.stepOffset,
    s1 = s0 + p.stepWidth,
    side = 0.14,
    rise = n ? h / n : 0;
  if (wood) {
    box(g, mat, 0, w, h - 0.04, h, 0, d + 0.02);
    box(g, M.cedar, 0, w, h - 0.2, h - 0.04, d - 0.04, d);
    box(g, M.cedar, 0, 0.04, h - 0.2, h - 0.04, 0, d);
    box(g, M.cedar, w - 0.04, w, h - 0.2, h - 0.04, 0, d);
    for (const x of [0.02, w - 0.11]) box(g, M.cedar, x, x + 0.09, 0, h - 0.2, d - 0.15, d - 0.06);
  } else {
    box(g, mat, p.openLeft ? -0.05 : 0, w, h - 0.2, h, 0, d);
    box(g, mat, p.openLeft ? 0.1 : 0, p.openRight ? w - 0.1 : w, 0, h - 0.2, 0, d - 0.14);
  }
  for (let i = 1; i < n; i++) {
    const y = h - i * rise,
      z = d + (i - 1) * run;
    if (wood) {
      box(g, mat, s0, s1, y - 0.04, y, z - 0.02, z + run + 0.02);
      box(g, M.cedar, s0 + 0.02, s1 - 0.02, Math.max(0, y - rise + 0.005), y - 0.04, z + run - 0.04, z + run - 0.01);
    } else box(g, mat, s0, s1, 0, y, z, z + run);
  }
  const zEnd = d + p.stepsOut;
  if (wood && n > 1)
    for (const x of [s0 + 0.03, s1 - 0.08])
      mesh(
        g,
        prism(
          [
            V(x, h - 0.05, d),
            V(x, h - 0.32, d),
            V(x, 0, zEnd - 0.12),
            V(x, 0, zEnd - 0.02),
            V(x, rise - 0.05, zEnd - 0.03),
          ],
          V(0.05, 0, 0),
        ),
        M.cedar,
      );
  const topAt = (z: number) => h - 0.08 - ((z - d) / (p.stepsOut + 0.12)) * (h - 0.1); // top of the sloping side walls
  if (p.sideWalls && n > 1)
    for (const x of [s0 - side, s1])
      mesh(
        g,
        prism(
          [
            V(x, 0, d - 0.14),
            V(x, topAt(d), d - 0.14),
            V(x, topAt(d), d),
            V(x, topAt(zEnd + 0.12), zEnd + 0.12),
            V(x, 0, zEnd + 0.12),
          ],
          V(side, 0, 0),
        ),
        M.porch,
      );
  if (!p.rails) return;
  const P = 0.09,
    high = p.railHeight;
  const post = (x: number, z: number, y0: number, y1: number) => {
    box(g, M.cedar, x - P / 2, x + P / 2, y0, y1, z - P / 2, z + P / 2);
    if (!wood) box(g, M.black, x - 0.065, x + 0.065, y0, y0 + 0.05, z - 0.065, z + 0.065);
  };
  // A railing between two points, which can slope.
  const rail = (ax: number, az: number, ay: number, bx: number, bz: number, by: number) => {
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.15) return;
    const u = V((bx - ax) / L, 0, (bz - az) / L),
      nrm = V(-u.z, 0, u.x);
    const bar = (lo: number, hi: number, wide: number, m: THREE.Material) => {
      const o = nrm.clone().multiplyScalar(-wide / 2);
      mesh(
        g,
        prism(
          [V(ax, ay + lo, az).add(o), V(bx, by + lo, bz).add(o), V(bx, by + hi, bz).add(o), V(ax, ay + hi, az).add(o)],
          nrm.clone().multiplyScalar(wide),
        ),
        m,
      );
    };
    bar(high - 0.04, high, 0.13, M.cedar);
    bar(high - 0.13, high - 0.04, 0.04, M.cedar);
    bar(0.07, 0.16, 0.04, M.cedar);
    const count = Math.max(1, Math.round(L / 0.12));
    for (let i = 1; i < count; i++) {
      const q = i / count,
        x = ax + (bx - ax) * q,
        z = az + (bz - az) * q,
        y = ay + (by - ay) * q;
      box(g, M.black, x - 0.01, x + 0.01, y + 0.12, y + high - 0.1, z - 0.01, z + 0.01);
    }
  };
  const i0 = 0.07,
    z1 = d - 0.07,
    gap0 = s0 - (p.sideWalls ? 0.07 : 0),
    gap1 = s1 + (p.sideWalls ? 0.07 : 0),
    first = p.openLeft ? i0 : 0,
    last = p.openRight ? w - i0 : w;
  const hasLeft = gap0 > first + 0.15,
    hasRight = gap1 < last - 0.15;
  if (p.openLeft) {
    rail(i0, 0, h, i0, z1, h);
    post(i0, z1, h, h + high - 0.04);
  }
  if (p.openRight) {
    rail(w - i0, 0, h, w - i0, z1, h);
    post(w - i0, z1, h, h + high - 0.04);
  }
  if (hasLeft) {
    rail(first, z1, h, gap0, z1, h);
    post(gap0, z1, h, h + high - 0.04);
  }
  if (hasRight) {
    rail(gap1, z1, h, last, z1, h);
    post(gap1, z1, h, h + high - 0.04);
  }
  for (const [name, x] of [
    ['left', gap0],
    ['right', gap1],
  ] as const)
    if ([name, 'both'].includes(p.stepRail) && n > 1) {
      const zb = zEnd - (p.sideWalls ? 0.22 : 0.05),
        yb = p.sideWalls ? topAt(zb) : 0;
      rail(x, z1, h, x, zb, yb);
      post(x, zb, yb, yb + high - 0.04);
    }
}

function opening(g: THREE.Group, o: Opening, base: number, M: Materials, step: boolean) {
  const x0 = o.offset,
    x1 = x0 + o.width,
    y0 = Math.max(0, base + o.sill),
    y1 = base + o.sill + o.height,
    f = 0.07;
  if (o.type === 'entry') return entry(g, o, base, M, step);
  box(g, M.trim, x0 - f, x0, y0 - (o.type === 'window' ? f : 0), y1 + f, -0.02, 0.05);
  box(g, M.trim, x1, x1 + f, y0 - (o.type === 'window' ? f : 0), y1 + f, -0.02, 0.05);
  box(g, M.trim, x0, x1, y1, y1 + f, -0.02, 0.06);
  if (o.type === 'window') box(g, M.trim, x0 - f - 0.02, x1 + f + 0.02, y0 - f - 0.02, y0, -0.02, 0.08);
  if (o.type === 'garage') {
    box(g, M.trim, x0, x1, y0, y1, -0.02, 0.015);
    for (let i = 1; i < 4; i++)
      box(g, M.dark, x0, x1, y0 + (i * (y1 - y0)) / 4 - 0.008, y0 + (i * (y1 - y0)) / 4 + 0.008, 0, 0.02);
  } else if (o.type === 'door') {
    box(g, M.door, x0, x1, y0, y1, -0.02, 0.02);
    box(g, M.metal, x0, x1, y0 - 0.02, y0 + 0.015, -0.02, 0.06);
    doorFace(g, o.glass, x0, x1, y0, y1, M);
    // A plain step for a door that has no porch.
    if (step) plainStep(g, x0, x1, base, M);
  } else {
    box(g, M.pane, x0, x1, y0, y1, -0.02, 0.015);
    const e = 0.045; // window frame, then the bars between panes
    for (const [a, b, c, d] of [
      [x0, x0 + e, y0, y1],
      [x1 - e, x1, y0, y1],
      [x0, x1, y0, y0 + e],
      [x0, x1, y1 - e, y1],
    ])
      box(g, M.trim, a, b, c, d, 0, 0.03);
    for (let i = 1; i < o.panes; i++) {
      const x = x0 + (o.width * i) / o.panes;
      box(g, M.trim, x - 0.03, x + 0.03, y0, y1, 0, 0.035);
    }
  }
}
function plainStep(g: THREE.Group, x0: number, x1: number, base: number, M: Materials) {
  if (base <= 0.15) return;
  const n = Math.ceil(base / 0.2);
  for (let i = 0; i < n; i++)
    box(
      g,
      M.concrete,
      x0 - 0.3,
      x1 + 0.3,
      0,
      base - 0.02 - i * (base / n),
      i ? 0.9 + (i - 1) * 0.28 : 0,
      0.9 + i * 0.28,
    );
}
/** What's on the door itself: its glass or raised panels, and the handle. */
function doorFace(g: THREE.Group, glass: DoorGlass, x0: number, x1: number, y0: number, y1: number, M: Materials) {
  const a = x0 + 0.13,
    b = x1 - 0.13,
    lo = y0 + (y1 - y0) * 0.52,
    hi = y1 - 0.12;
  if (glass === 'none') {
    const mid = y0 + (y1 - y0) * 0.45;
    for (const [c, d] of [
      [y0 + 0.2, mid - 0.06],
      [mid + 0.06, y1 - 0.13],
    ])
      for (const [e, f] of [
        [a, (a + b) / 2 - 0.045],
        [(a + b) / 2 + 0.045, b],
      ]) {
        box(g, M.black, e - 0.006, f + 0.006, c - 0.006, d + 0.006, 0, 0.0212);
        box(g, M.door, e + 0.006, f - 0.006, c + 0.006, d - 0.006, 0, 0.03);
      }
  } else if (glass === 'leaded') {
    box(g, M.leaded, a, b, lo, hi, 0, 0.026);
    for (const x of [a + 0.05, a + 0.09, b - 0.09, b - 0.05]) box(g, M.black, x - 0.004, x + 0.004, lo, hi, 0, 0.031);
    for (const y of [lo + 0.05, lo + 0.1, hi - 0.1, hi - 0.05]) box(g, M.black, a, b, y - 0.004, y + 0.004, 0, 0.031);
  } else {
    box(g, M.pane, a, b, lo, hi, 0, 0.026);
    if (glass === 'split')
      for (const [e0, e1, f0, f1] of [
        [a - 0.035, a, lo - 0.035, hi + 0.035],
        [b, b + 0.035, lo - 0.035, hi + 0.035],
        [a, b, hi, hi + 0.035],
        [a, b, lo - 0.035, lo],
        [a, b, (lo + hi) / 2 - 0.018, (lo + hi) / 2 + 0.018],
      ])
        box(g, M.trim, e0, e1, f0, f1, 0, 0.034);
  }
  const knob = x1 - 0.06;
  box(g, M.metal, knob - 0.02, knob + 0.02, y0 + 0.92, y0 + 1.06, 0, 0.06);
}
/** A door unit: glass on both sides, glass across the top, and the door in the middle. */
function entry(g: THREE.Group, o: Opening, base: number, M: Materials, step: boolean) {
  const x0 = o.offset,
    x1 = x0 + o.width,
    y0 = base + o.sill,
    y1 = y0 + o.height,
    f = 0.07,
    { frame: e, post, sill } = ENTRY,
    { side } = entryParts(o);
  const d0 = x0 + (o.width - o.leaf) / 2,
    d1 = d0 + o.leaf,
    top = y0 + sill + o.leafHeight;
  box(g, M.trim, x0 - f, x0, y0, y1 + f, -0.02, 0.05);
  box(g, M.trim, x1, x1 + f, y0, y1 + f, -0.02, 0.05);
  box(g, M.trim, x0, x1, y1, y1 + f, -0.02, 0.06);
  box(g, M.pane, x0, x1, y0, y1, -0.02, 0.012);
  for (const [a, b, c, d] of [
    [x0, x0 + e, y0, y1],
    [x1 - e, x1, y0, y1],
    [x0, x1, y1 - e, y1],
    [x0, x1, top, top + post],
    [d0 - post, d0, y0, top],
    [d1, d1 + post, y0, top],
  ])
    box(g, M.trim, a, b, c, d, 0, 0.045);
  if (side > 0)
    for (const [a, b] of [
      [x0 + e, d0 - post],
      [d1 + post, x1 - e],
    ])
      box(g, M.trim, a, b, y0, y0 + 0.09, 0, 0.03); // bottom rail of each side glass
  box(g, M.metal, x0, x1, y0 - 0.02, y0 + sill, -0.02, 0.07);
  box(g, M.door, d0, d1, y0 + sill, top, -0.02, 0.02);
  doorFace(g, o.glass, d0, d1, y0 + sill, top, M);
  if (step) plainStep(g, x0, x1, base, M);
}
