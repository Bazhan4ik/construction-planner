import type { House, Opening, Plan, Porch, Property, Rect, RoomWall, Section, Wall } from './types.ts';

// Lot coordinates, in metres: x runs from the left lot line (standing on the street, facing the
// house) and z runs from the front lot line back. Wall offsets are measured from the left end of
// a wall while standing outside facing it.

export type Point2 = [number, number];
/** A wall seen from outside: where its left end is, which way it runs, and which way is out. */
export interface Frame {
  origin: Point2;
  along: Point2;
  out: Point2;
  length: number;
}

const SIDES: Record<string, Wall> = { '0,-1': 'front', '0,1': 'back', '-1,0': 'left', '1,0': 'right' };
export const FLAT_SLOPE = 0.02;
export const FASCIA = 0.16; // depth of the board along the roof edge

export function wallFrame(s: Section, wall: Wall): Frame {
  switch (wall) {
    case 'front':
      return { origin: [s.x, s.z], along: [1, 0], out: [0, -1], length: s.width };
    case 'back':
      return { origin: [s.x + s.width, s.z + s.depth], along: [-1, 0], out: [0, 1], length: s.width };
    case 'left':
      return { origin: [s.x, s.z + s.depth], along: [0, -1], out: [-1, 0], length: s.depth };
    default:
      return { origin: [s.x + s.width, s.z], along: [0, 1], out: [1, 0], length: s.depth };
  }
}

export function unionArea(rects: Rect[]) {
  const xs = [...new Set(rects.flatMap((r) => [r.x0, r.x1]))].sort((a, b) => a - b);
  const zs = [...new Set(rects.flatMap((r) => [r.z0, r.z1]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < zs.length - 1; j++) {
      const x = (xs[i] + xs[i + 1]) / 2,
        z = (zs[j] + zs[j + 1]) / 2;
      if (rects.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1))
        area += (xs[i + 1] - xs[i]) * (zs[j + 1] - zs[j]);
    }
  return area;
}
export const sectionRect = (s: Section): Rect => ({ x0: s.x, x1: s.x + s.width, z0: s.z, z1: s.z + s.depth });
export const overlaps = (a: Rect, b: Rect, m = 0.005) =>
  a.x0 < b.x1 - m && a.x1 > b.x0 + m && a.z0 < b.z1 - m && a.z1 > b.z0 + m;

/** A section's roof: its outline, the underside and top of its edge, its peak, and its height at any point. The ridge is midway between the eaves. */
export type RoofShape = ReturnType<typeof roofShape>;
export function roofShape(house: House, s: Section) {
  const r = {
    x0: s.x - s.overhangLeft,
    x1: s.x + s.width + s.overhangRight,
    z0: s.z - s.overhangFront,
    z1: s.z + s.depth + s.overhangBack,
  };
  const side = s.ridge === 'side',
    soffit = house.floorHeight + s.wallHeight,
    eave = soffit + FASCIA;
  const [w, d] = [r.x1 - r.x0, r.z1 - r.z0],
    half = (s.roof === 'hip' ? Math.min(w, d) : side ? d : w) / 2;
  const peak = s.roof === 'flat' ? eave : Math.max(s.peak, eave + 0.05),
    k = (peak - eave) / half;
  const mid = side ? (r.z0 + r.z1) / 2 : (r.x0 + r.x1) / 2;
  const at = (x: number, z: number) =>
    s.roof === 'flat'
      ? eave
      : s.roof === 'hip'
        ? eave + k * Math.min(x - r.x0, r.x1 - x, z - r.z0, r.z1 - z)
        : peak - k * Math.abs((side ? z : x) - mid);
  return { rect: r, side, soffit, eave, peak, k, mid, at };
}

/**
 * Where a gable roof runs into the next section's roof at one end: how far its ridge and its eaves reach, and `limit`, the farthest it goes.
 * A roof higher than its neighbour gets a `hip`: its end slopes down to land on the neighbour's ridge. Null if that end is open.
 */
export interface Join {
  ridge: number;
  eave: number;
  limit: number;
  hip: { half: number; peak: number; k: number } | null;
  host: RoofShape;
}
export function roofJoin(house: House, s: Section, end: Wall): Join | null {
  if (s.roof !== 'gable') return null;
  const own = roofShape(house, s),
    far = end === 'back' || end === 'right',
    x = end === 'left' || end === 'right';
  const wall = { front: s.z, back: s.z + s.depth, left: s.x, right: s.x + s.width }[end];
  const [a0, a1] = x ? [s.z, s.z + s.depth] : [s.x, s.x + s.width];
  for (const o of house.sections) {
    if (o === s || o.roof === 'flat') continue;
    const near = x ? (far ? o.x : o.x + o.width) : far ? o.z : o.z + o.depth,
      [b0, b1] = x ? [o.z, o.z + o.depth] : [o.x, o.x + o.width];
    if (Math.abs(near - wall) > 0.02 || Math.min(a1, b1) - Math.max(a0, b0) < (a1 - a0) / 2) continue;
    const h = roofShape(house, o);
    const higher = own.peak > h.peak + 0.002;
    if (higher && (h.side === own.side || o.roof !== 'gable' || own.eave > h.peak - 0.05)) continue;
    if (own.peak < h.soffit || h.side === own.side) return { ridge: wall, eave: wall, limit: wall, hip: null, host: h };
    const edge = x ? (far ? h.rect.x0 : h.rect.x1) : far ? h.rect.z0 : h.rect.z1;
    const meet = (y: number) => {
      const a = h.mid - ((far ? 1 : -1) * Math.max(0, h.peak - y)) / h.k;
      return far ? Math.max(a, edge) : Math.min(a, edge);
    };
    if (!higher) return { ridge: meet(own.peak), eave: meet(own.eave), limit: h.mid, hip: null, host: h };
    // As steep as the sides, unless that would use up the whole ridge.
    const half = (own.peak - h.peak) / own.k,
      start = x ? (far ? own.rect.x0 : own.rect.x1) : far ? own.rect.z0 : own.rect.z1,
      back = Math.min(half, Math.abs(h.mid - start) * 0.8);
    return {
      ridge: h.mid - (far ? back : -back),
      eave: meet(own.eave),
      limit: h.mid,
      hip: { half, peak: h.peak, k: (own.peak - h.peak) / back },
      host: h,
    };
  }
  return null;
}

/**
 * A gable roof in its own directions: `across` is the way it slopes, `along` follows the ridge. Each face is a flat polygon of
 * [across, height, along] points with its slope k, and each end is open or joined to the next roof.
 */
export type Point3 = [number, number, number];
export function gableRoof(house: House, s: Section) {
  const roof = roofShape(house, s),
    { rect: r, side, eave, peak, mid, k } = roof;
  const edges = side ? [r.z0, r.z1] : [r.x0, r.x1],
    walls = side ? [s.z, s.z + s.depth] : [s.x, s.x + s.width];
  const ends = (side ? (['left', 'right'] as const) : (['front', 'back'] as const)).map((name, i) => {
    const join = roofJoin(house, s, name),
      wall = side ? [s.x, s.x + s.width][i] : [s.z, s.z + s.depth][i],
      open = side ? [r.x0, r.x1][i] : [r.z0, r.z1][i];
    return { open: !join, join, wall, ridge: join?.ridge ?? open, eave: join?.eave ?? open, sgn: i ? 1 : -1 };
  });
  const corner = (e: (typeof ends)[number], out: number): Point3[] =>
    e.join?.hip ? [[mid + out * e.join.hip.half, e.join.hip.peak, e.join.limit]] : []; // where a hip lands on the other ridge
  const faces: { k: number; pts: Point3[] }[] = edges.map((c, i) => {
    const out = i ? 1 : -1;
    return {
      k,
      pts: [
        [mid, peak, ends[0].ridge],
        [mid, peak, ends[1].ridge],
        ...corner(ends[1], out),
        [c, eave, ends[1].eave],
        [c, eave, ends[0].eave],
        ...corner(ends[0], out),
      ],
    };
  });
  for (const e of ends)
    if (e.join?.hip) faces.push({ k: e.join.hip.k, pts: [[mid, peak, e.ridge], ...corner(e, -1), ...corner(e, 1)] });
  return { ...roof, edges, walls, ends, faces };
}

/** The top of a section's roof at a point, including the way it runs into its neighbours. -Infinity where this roof doesn't reach. */
export function roofTop(house: House, s: Section) {
  const r = roofShape(house, s),
    across = r.side ? [r.rect.z0, r.rect.z1] : [r.rect.x0, r.rect.x1],
    along = r.side ? [r.rect.x0, r.rect.x1] : [r.rect.z0, r.rect.z1];
  const joins = (r.side ? (['left', 'right'] as const) : (['front', 'back'] as const)).map((end) =>
    roofJoin(house, s, end),
  );
  return (x: number, z: number) => {
    const [c, a] = r.side ? [z, x] : [x, z];
    let y = r.at(x, z);
    if (c < across[0] || c > across[1]) return -Infinity;
    for (const [i, j] of joins.entries()) {
      const past = (at: number) => (i ? a - at : at - a);
      if (past(j ? j.limit : along[i]) > 0) return -Infinity;
      if (j?.hip) y = Math.min(y, r.peak - j.hip.k * Math.max(0, past(j.ridge)));
    }
    return y;
  };
}
/** Which part's roof is on top at a point. */
export function topRoof(house: House, x: number, z: number) {
  return house.sections
    .filter((s) => !s.detached)
    .map((s) => ({ s, top: roofTop(house, s) }))
    .map((q) => ({ ...q, y: q.top(x, z) }))
    .reduce((a, b) => (b.y > a.y + 0.005 ? b : a));
}
/** Does another part's roof run over any corner of this skylight? */
export function roofedOver(house: House, d: { section: string; x: number; z: number; width: number; depth: number }) {
  const s = house.sections.find((q) => q.id === d.section);
  if (!s || s.detached) return false;
  return [0, 1].some((i) =>
    [0, 1].some((j) => {
      const [x, z] = [s.x + d.x + i * d.width, s.z + d.z + j * d.depth];
      return topRoof(house, x, z).y > roofTop(house, s)(x, z) + 0.01;
    }),
  );
}

/** Skylights and vents lie on the roof. Everything else is on a wall. */
export const onRoof = (d: { type?: string }) => d.type === 'skylight' || d.type === 'vent';

/** The parts of each section's walls that aren't covered by another section. */
export type WallRun = ReturnType<typeof openWalls>[number];
export function openWalls(house: House) {
  return house.sections.flatMap((s) =>
    (['front', 'back', 'left', 'right'] as const).flatMap((wall) => {
      const f = wallFrame(s, wall);
      let free: Point2[] = [[0, f.length]];
      for (const o of house.sections) {
        if (o === s) continue;
        const q = sectionRect(o),
          hit = localRect(f, 0, f.length, 0.01, 0.02),
          x = f.along[0] !== 0;
        if (!overlaps(q, hit, 0)) continue;
        const u = (x ? [q.x0, q.x1] : [q.z0, q.z1])
          .map((v) => (v - f.origin[x ? 0 : 1]) * f.along[x ? 0 : 1])
          .sort((a, b) => a - b);
        free = free.flatMap(([a, b]) =>
          (
            [
              [a, Math.min(b, u[0])],
              [Math.max(a, u[1]), b],
            ] as Point2[]
          ).filter(([m, n]) => n - m > 0.02),
        );
      }
      return free.map(([u0, u1]) => ({
        section: s.id,
        frame: f,
        wall,
        u0,
        u1,
        length: u1 - u0,
        strip: localRect(f, u0, u1, -0.03, 0.03),
      }));
    }),
  );
}

/** An existing porch or landing, with its steps down to the ground. */
export type PlacedPorch = ReturnType<typeof placePorch>;
export function placePorch(house: House, p: Porch) {
  const s = house.sections.find((q) => q.id === p.section)!,
    frame = wallFrame(s, p.wall);
  const risers = p.height < 0.05 ? 0 : Math.max(1, Math.round(p.height / 0.175)),
    stepsOut = Math.max(0, risers - 1) * p.stepRun;
  const beside = (u: number, v: number) => {
    const q = localRect(frame, u - 0.01, u + 0.01, v - 0.01, v + 0.01);
    return house.sections.some((o) => overlaps(sectionRect(o), q, 0));
  };
  return {
    ...p,
    frame,
    risers,
    stepsOut,
    faces: p.wall,
    rect: localRect(frame, p.offset, p.offset + p.width, 0, p.depth),
    stepRect: localRect(
      frame,
      p.offset + p.stepOffset,
      p.offset + p.stepOffset + p.stepWidth,
      p.depth,
      p.depth + stepsOut,
    ),
    openLeft: !beside(p.offset - 0.05, p.depth / 2),
    openRight: !beside(p.offset + p.width + 0.05, p.depth / 2),
  };
}

export type Yards = Record<Wall, number>;
function yards(rects: Rect[], lot: Property): Yards {
  return {
    left: Math.min(...rects.map((r) => r.x0)),
    right: lot.lotWidth - Math.max(...rects.map((r) => r.x1)),
    front: Math.min(...rects.map((r) => r.z0)),
    back: lot.lotDepth - Math.max(...rects.map((r) => r.z1)),
  };
}

export function localRect(frame: Frame, u0: number, u1: number, v0: number, v1: number): Rect {
  const at = (u: number, v: number) => [
    frame.origin[0] + frame.along[0] * u + frame.out[0] * v,
    frame.origin[1] + frame.along[1] * u + frame.out[1] * v,
  ];
  const [a, b] = [at(u0, v0), at(u1, v1)];
  return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) };
}

/** A front door unit: the door in the middle, a strip of glass on each side and one across the top. Sizes of the clear parts. */
export const ENTRY = { frame: 0.045, post: 0.05, sill: 0.02 };
export function entryParts(o: Opening) {
  const { frame, post, sill } = ENTRY;
  return {
    side: Math.max(0, (o.width - 2 * frame - 2 * post - o.leaf) / 2),
    top: Math.max(0, o.height - sill - o.leafHeight - post - frame),
  };
}

/** The single window used by "solid wall with one window". */
export function sideWindow(free: number, h: number, k: number) {
  const width = Math.min(1.5, free - 0.6),
    sill = Math.max(0.8, k);
  const height = Math.min(1.2, h - 0.2 - sill);
  return width > 0.3 && height > 0.3 ? { width, height, sill } : null;
}

export type Geo = ReturnType<typeof derive>;
/** Everything worked out from a plan's sizes: areas, distances to the lot lines, steps, and the sunroom's walls and roof. */
export function derive(plan: Plan) {
  const { property: lot, house, sunroom: sr } = plan;
  const host = house.sections.find((s) => s.id === sr.section) ?? house.sections[0];
  const frame = wallFrame(host, sr.wall);
  const rect = localRect(frame, sr.offset, sr.offset + sr.width, 0, sr.projection);
  const { width: w, projection: p, wallHeight: h, floorHeight: fh, kneeWall: k } = sr;

  // Roof: a shed or flat roof is highest at the house, a gable is highest along its centre line.
  const slope = sr.roof === 'flat' ? FLAT_SLOPE : sr.pitch / 12;
  const rise = sr.roof === 'gable' ? (w / 2) * slope : p * slope;
  const floorArea = w * p;
  const slopeFactor = Math.hypot(1, slope);
  const roofPlan =
    sr.roof === 'gable' ? (w + 2 * sr.overhang) * (p + sr.overhang) : (w + 2 * sr.overhang) * (p + sr.overhang);
  const roofSurface = roofPlan * slopeFactor;
  // Share of the floor with a ceiling of at least t above it.
  const shareAbove = (t: number) => (h >= t ? 1 : rise <= 0 ? 0 : Math.max(0, 1 - (t - h) / rise));

  // Walls. `area` is from the ground to the ceiling (the building code's "exposing building face").
  const side = (v: number[]) => SIDES[v.map((n) => Math.round(n) || 0).join(',')];
  const neg = (v: number[]) => v.map((n) => -n);
  const sideUpper = sr.roof === 'gable' ? 0 : (p * rise) / 2,
    upper = { outer: sr.roof === 'gable' ? (w * rise) / 2 : 0, left: sideUpper, right: sideUpper };
  const doorHeight = Math.min(2.05, h - 0.05);
  const wall = (name: RoomWall, dir: number[], len: number) => {
    const hasDoor = sr.door.wall === name;
    const doorW = hasDoor ? Math.min(sr.door.width, len) : 0;
    const glazed = sr.walls[name] === 'glass';
    const pane = sr.walls[name] === 'window' ? sideWindow(len - doorW, h, k) : null;
    const glass = glazed
      ? (len - doorW) * (h - k) + doorW * h + upper[name]
      : doorW * doorHeight + (pane ? pane.width * pane.height : 0);
    return {
      faces: side(dir),
      length: len,
      doorWidth: doorW,
      glazed,
      glass,
      pane,
      area: len * (h + fh) + upper[name],
      solid: len * h + upper[name] - glass,
    };
  };
  const walls = {
    outer: wall('outer', frame.out, w),
    left: wall('left', neg(frame.along), p),
    right: wall('right', frame.along, p),
  };

  const attached = house.sections.filter((s) => !s.detached || s === host);
  const houseRects = attached.map((s) => sectionRect(s)),
    allRects = house.sections.map((s) => sectionRect(s));
  const before = yards(houseRects, lot);
  const added = sr.show ? [rect] : [];
  const after = yards([...houseRects, ...added], lot);
  const own = yards([rect], lot);
  const ov = sr.overhang;
  const roofRect = localRect(frame, sr.offset - ov, sr.offset + w + ov, 0, p + ov);

  // Steps from the door down to the ground.
  const risers = fh < 0.05 ? 0 : Math.max(1, Math.ceil(fh / 0.2 - 1e-6));
  const landing = risers > 1 ? 1 : 0;
  const run = 0.28;
  const stepsOut = risers ? landing + (risers - 1) * run + (risers === 1 ? 0.4 : 0) : 0;
  const stepWidth = Math.max(1, Math.min(sr.door.width, walls[sr.door.wall]?.length ?? w));
  const steps = { risers, rise: risers ? fh / risers : 0, landing, run, out: stepsOut, width: stepWidth };
  const d0 = sr.door.offset,
    d1 = d0 + stepWidth;
  const stepRect = !risers
    ? null
    : sr.door.wall === 'outer'
      ? localRect(frame, sr.offset + d0, sr.offset + d1, p, p + stepsOut)
      : // Facing the left wall from outside, its left end touches the house. Facing the right wall, its left end is the outer corner.
        sr.door.wall === 'left'
        ? localRect(frame, sr.offset - stepsOut, sr.offset, d0, d1)
        : localRect(frame, sr.offset + w, sr.offset + w + stepsOut, p - d1, p - d0);

  const houseArea = unionArea(houseRects),
    builtArea = unionArea(allRects);
  const garageArea = unionArea(house.sections.filter((s) => s.garage).map((s) => sectionRect(s)));
  const lotArea = lot.lotWidth * lot.lotDepth;
  const roofRects = house.sections.map((s) => roofShape(house, s).rect);
  const porches = house.porches.map((p) => placePorch(house, p));

  // Openings in the house wall that end up inside, or cut by the roof of, the sunroom.
  const roofTop = fh + h + rise + 0.2;
  const touched = house.openings.filter(
    (o) =>
      sr.show &&
      o.section === host.id &&
      o.wall === sr.wall &&
      o.type !== 'garage' &&
      o.offset < sr.offset + w &&
      o.offset + o.width > sr.offset,
  );
  const covered = touched.filter((o) => house.floorHeight + o.sill + o.height <= fh + h + rise);
  const clipped = touched.filter((o) => !covered.includes(o) && house.floorHeight + o.sill < roofTop);

  const ridgeAlongWall =
    host.ridge === 'side' ? ['front', 'back'].includes(sr.wall) : ['left', 'right'].includes(sr.wall);
  const eaveSide = host.roof !== 'gable' || ridgeAlongWall;
  const soffit = eaveSide ? house.floorHeight + host.wallHeight : Infinity;

  return {
    host,
    frame,
    rect,
    roofRect,
    slope,
    rise,
    slopeFactor,
    floorArea,
    roofPlan,
    roofSurface,
    shareAbove,
    walls,
    doorHeight,
    before,
    after,
    own,
    yardsOf: (rects: Rect[]) => yards(rects, lot),
    steps,
    stepRect,
    porches,
    blockedPorches: porches.filter((p) => sr.show && (overlaps(p.rect, rect) || overlaps(p.stepRect, rect))),
    houseArea,
    garageArea,
    lotArea,
    coverageBefore: (builtArea + lot.otherBuildings) / lotArea,
    coverage: (unionArea([...allRects, ...added]) + lot.otherBuildings) / lotArea,
    coverageNoGarage: (unionArea([...allRects, ...added]) - garageArea + lot.otherBuildings) / lotArea,
    roofShare: (unionArea([...roofRects, ...(sr.show ? [roofRect] : [])]) + lot.otherBuildings) / lotArea,
    // The by-law measures a sloped roof halfway between eave and ridge, and a nearly flat roof (under 20°) at its top.
    height: fh + h + (sr.roof !== 'gable' && (Math.atan(slope) * 180) / Math.PI < 20 ? rise : rise / 2),
    roofTop,
    soffit,
    covered,
    clipped,
    frameLength: frame.length,
  };
}
