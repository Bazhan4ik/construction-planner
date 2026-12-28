import * as THREE from 'three';
import type { House, Item, ItemList, Plan, Section } from '../model/types.ts';
import { type Geo, type RoofShape, gableRoof, roofShape } from '../model/geometry.ts';
import type { Change } from '../model/versions.ts';
import { hasSteps } from '../model/placement.ts';
import { buildItem } from './items.ts';
import type { Materials } from './materials.ts';
import { V, box, mesh, prism } from './shapes.ts';

/** Everything here is built in lot coordinates (x from the left lot line, z from the front one) and turned into scene space by `at`. With `only`, just the parts a version changes are built. */
export function buildHouse(plan: Plan, geo: Geo, M: Materials, only: Change | null = null) {
  const group = new THREE.Group(),
    { house, property: lot } = plan;
  const at = (x: number, y: number, z: number) => V(x - lot.lotWidth / 2, y, lot.lotDepth / 2 - z);
  const block = (mat: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const [a, b] = [at(x0, y0, z1), at(x1, y1, z0)];
    return box(group, mat, a.x, b.x, y0, y1, a.z, b.z);
  };
  // Tags tell the editor what was clicked: a wall or roof something can go on, or which part of the house it is.
  const tag = (m: THREE.Object3D | null, s: Section, surface: 'wall' | 'roof' | null) => {
    if (m) Object.assign(m.userData, { part: s.id, surface });
  };
  const inHouse = (x: number, z: number, not: Section) =>
    house.sections.some(
      (o) => o !== not && x > o.x - 0.02 && x < o.x + o.width + 0.02 && z > o.z - 0.02 && z < o.z + o.depth + 0.02,
    );
  const base = house.floorHeight,
    low = Math.min(house.foundationHeight, base);
  for (const s of house.sections) {
    const x1 = s.x + s.width,
      z1 = s.z + s.depth,
      roof = roofShape(house, s),
      top = roof.soffit;
    if (!only || only.sections.has(s.id)) {
      tag(block(M.foundation, s.x + 0.03, x1 - 0.03, 0, base, s.z + 0.03, z1 - 0.03), s, 'wall');
      tag(block(M.siding, s.x, x1, low, top, s.z, z1), s, 'wall');
      for (const [x, z] of [
        [s.x, s.z],
        [x1, s.z],
        [s.x, z1],
        [x1, z1],
      ])
        if (!inHouse(x, z, s))
          block(
            M.trim,
            x - (x === s.x ? 0.012 : 0.09),
            x + (x === s.x ? 0.09 : 0.012),
            low - 0.01,
            top,
            z - (z === s.z ? 0.012 : 0.09),
            z + (z === s.z ? 0.09 : 0.012),
          );
      const from = group.children.length;
      buildRoof(group, house, s, roof, at, M);
      for (const m of group.children.slice(from) as THREE.Mesh[])
        tag(m, s, m.material === M.roof ? 'roof' : m.material === M.siding ? 'wall' : null);
    }
  }
  const each = (list: ItemList, i: number) => {
    const item = house[list][i];
    if (only && !(only.drawn[list] as Item[]).includes(item)) return;
    const g = buildItem(plan, M, list, item, {
      step: list === 'openings' && !hasSteps(house, house.openings[i]) && !geo.covered.includes(house.openings[i]),
    });
    g.userData.item = { list, i };
    g.userData.replaced = list === 'porches' && geo.blockedPorches.includes(geo.porches[i]);
    group.add(g);
  };
  for (const list of ['openings', 'details', 'porches'] as const) house[list].forEach((_, i) => each(list, i));
  return group;
}

/** Turn a finished group see-through. Its nearest surface is found first, so walls and roofs behind it don't pile up into a murky blend. */
export function seeThrough(group: THREE.Group, amount: number) {
  const clones = new Map<THREE.Material, THREE.Material>(),
    meshes: THREE.Mesh[] = [],
    near = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 };
  const depth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, ...near });
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const m of meshes) {
    const own = m.material as THREE.Material,
      faded = (c: THREE.Material) =>
        Object.assign(c, { transparent: true, opacity: c.opacity * amount, depthWrite: false, ...near });
    if (!own.transparent) {
      const d = new THREE.Mesh(m.geometry, depth);
      d.renderOrder = 1;
      m.add(d);
    }
    if (m.userData.ownMaterial) faded(own);
    else {
      if (!clones.has(own)) clones.set(own, faded(own.clone()));
      m.material = clones.get(own)!;
    }
    m.renderOrder = 2;
    m.castShadow = m.receiveShadow = false;
  }
  group.userData.materials = [depth, ...clones.values()];
}

function buildRoof(
  group: THREE.Group,
  house: House,
  s: Section,
  roof: RoofShape,
  at: (x: number, y: number, z: number) => THREE.Vector3,
  M: Materials,
) {
  const { rect: r, soffit, eave, peak, mid, side } = roof,
    t = 0.15,
    drop = V(0, -t, 0);
  const add = (pts: THREE.Vector3[], by: THREE.Vector3, mat: THREE.Material) => mesh(group, prism(pts, by), mat);
  if (s.roof !== 'gable') {
    // Flat and hip roofs: an edge board all the way round.
    const [a, b, c, e] = [
      [r.x0, r.z0],
      [r.x1, r.z0],
      [r.x1, r.z1],
      [r.x0, r.z1],
    ].map(([x, z]) => at(x, eave, z));
    box(group, M.fascia, a.x - 0.03, b.x + 0.03, soffit - 0.02, eave - 0.01, c.z - 0.03, a.z + 0.03);
    if (s.roof === 'flat') return void add([a, b, c, e], V(0, 0.06, 0), M.roof);
    const w = r.x1 - r.x0,
      d = r.z1 - r.z0,
      n = Math.min(w, d) / 2;
    const [p, q] =
      w >= d
        ? [at(r.x0 + n, peak, r.z0 + n), at(r.x1 - n, peak, r.z0 + n)]
        : [at(r.x0 + n, peak, r.z0 + n), at(r.x0 + n, peak, r.z1 - n)];
    for (const f of w >= d
      ? [
          [a, b, q, p],
          [c, e, p, q],
          [e, a, p],
          [b, c, q],
        ]
      : [
          [a, b, p],
          [c, e, q],
          [e, a, p, q],
          [b, c, q, p],
        ])
      add(
        f.filter((v, i) => i === 0 || v.distanceTo(f[i - 1]) > 1e-3),
        drop,
        M.roof,
      );
    return;
  }
  // Gable. `across` is the direction the roof slopes in, `along` follows the ridge.
  const Q = (across: number, y: number, along: number) => (side ? at(along, y, across) : at(across, y, along)),
    dir = (across: number, along: number) => (side ? V(along, 0, -across) : V(across, 0, -along));
  const { edges, walls, ends, faces } = gableRoof(house, s),
    [e0, e1] = ends;
  for (const f of faces)
    add(
      f.pts.map((p) => Q(...p)),
      drop,
      M.roof,
    );
  edges.forEach((c, i) => {
    const out = i ? 1 : -1;
    add(
      [
        Q(c, soffit - 0.02, e0.eave),
        Q(c, soffit - 0.02, e1.eave),
        Q(c, eave + 0.012, e1.eave),
        Q(c, eave + 0.012, e0.eave),
      ],
      dir(out * 0.03, 0),
      M.fascia,
    );
    if (Math.abs(c - walls[i]) > 0.02)
      add(
        [
          Q(c, soffit - 0.015, e0.open ? e0.wall - e0.sgn * 0.02 : e0.eave),
          Q(c, soffit - 0.015, e1.open ? e1.wall - e1.sgn * 0.02 : e1.eave),
          Q(walls[i], soffit - 0.015, e1.open ? e1.wall - e1.sgn * 0.02 : e1.eave),
          Q(walls[i], soffit - 0.015, e0.open ? e0.wall - e0.sgn * 0.02 : e0.eave),
        ],
        V(0, 0.025, 0),
        M.soffit,
      );
  });
  // Walls taller than the roof they run into need siding between that roof and their own eaves.
  for (const e of ends)
    if (e.join && e.join.limit !== e.wall)
      for (const [i, c] of walls.entries()) {
        const h = e.join.host,
          low = h.side ? h.at(c, e.wall) : h.at(e.wall, c),
          reach = h.mid - (e.sgn * (h.peak - soffit)) / h.k;
        if (soffit > low + 0.02 && soffit < h.peak)
          add([Q(c, low, e.wall), Q(c, soffit, e.wall), Q(c, soffit, reach)], dir(i ? -0.1 : 0.1, 0), M.siding);
      }
  for (const e of ends)
    if (e.open) {
      // The siding carries on under the roof edge, all the way out to the eaves.
      add(
        [Q(edges[0], soffit, e.wall), Q(edges[1], soffit, e.wall), Q(mid, peak - t, e.wall)],
        dir(0, -e.sgn * 0.1),
        M.siding,
      );
      for (const c of edges)
        add(
          [
            Q(mid, peak + 0.012, e.ridge),
            Q(c, eave + 0.012, e.ridge),
            Q(c, eave - 0.19, e.ridge),
            Q(mid, peak - 0.19, e.ridge),
          ],
          dir(0, e.sgn * 0.03),
          M.fascia,
        );
    }
}
