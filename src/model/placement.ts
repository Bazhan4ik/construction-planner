import type { Detail, House, Item, ItemList, Items, Opening, Porch, Section, Wall } from './types.ts';
import { FASCIA, onRoof, openWalls, roofJoin, roofShape, roofTop, roofedOver, topRoof, wallFrame } from './geometry.ts';

// Where things can go on the house, and how they line up with what's already there.
// Heights are above the ground here. Openings store theirs above the main floor.

/** A point on a wall (u from its left end, y above the ground) or on the roof (lot coordinates). */
export type Spot =
  { on: 'wall'; section: string; wall: Wall; u: number; y: number } | { on: 'roof'; x: number; z: number };
export interface Box {
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}
/** A line something snapped to: along a wall (`u` upright, `y` level) or on the roof (`x` or `z`). */
export type Guide =
  { on: 'wall'; section: string; wall: Wall; u?: number; y?: number } | { on: 'roof'; x?: number; z?: number };
/** A distance to show beside the thing being placed. */
export type Gap = { length: number } & (
  | { on: 'wall'; from: [number, number]; to: [number, number] }
  | { on: 'roof'; from: [number, number]; to: [number, number] }
);

const sectionOf = (house: House, id: string) => house.sections.find((s) => s.id === id)!;
export const isDoor = (o: Item) => 'type' in o && ['door', 'entry', 'patio', 'garage'].includes(o.type);
/** Doors, steps and downspouts keep their height and only slide along the wall. */
const slidesOnly = (list: ItemList, o: Item) =>
  list === 'porches' || isDoor(o) || ('type' in o && o.type === 'downspout');
const roofItem = (list: ItemList, o: Item): o is Detail => list === 'details' && onRoof(o as Detail);
/** The dark patch under a gable's peak belongs to its roof, so it can't be moved. */
export const isFixed = (o: Item) => 'type' in o && o.type === 'peakCap';

// ---- On a wall ----

/** What an item covers on its wall. */
export function wallBox(house: House, list: ItemList, item: Item): Box {
  if (list === 'openings') {
    const o = item as Opening,
      y = house.floorHeight + o.sill;
    return { u0: o.offset, u1: o.offset + o.width, y0: y, y1: y + o.height };
  }
  if (list === 'porches') {
    const p = item as Porch;
    return { u0: p.offset, u1: p.offset + p.width, y0: 0, y1: p.height };
  }
  const d = item as Detail,
    box = (left: number, right: number, down: number, up: number) => ({
      u0: d.offset - left,
      u1: d.offset + right,
      y0: d.height - down,
      y1: d.height + up,
    });
  switch (d.type) {
    case 'lamp':
      return box(0.13, 0.13, 0.06, 0.18);
    case 'number': {
      const more = Math.max(0, Math.min(6, d.text.length) - 1);
      return box(0.11, 0.11 + more * 0.19, 0.11 + more * 0.11, 0.11);
    }
    case 'meter':
      return box(0.18, 0.18, 0.25, 0.25);
    case 'downspout':
      return { u0: d.offset - 0.04, u1: d.offset + 0.04, y0: 0.05, y1: d.top };
    default:
      return box(d.width / 2, d.width / 2, d.width / 2, d.width / 2);
  }
}
const tidy = (n: number) => Math.round(n * 1e4) / 1e4;
const shifted = (list: ItemList, item: Item, du: number, dy: number): Item => {
  if (list === 'openings') {
    const o = item as Opening;
    return { ...o, offset: tidy(o.offset + du), sill: tidy(o.sill + dy) };
  }
  if (list === 'porches') {
    const p = item as Porch;
    return { ...p, offset: tidy(p.offset + du) };
  }
  const d = item as Detail;
  return { ...d, offset: tidy(d.offset + du), height: tidy(d.height + dy) };
};

/** Height of the top of a wall. The siding of a gable end carries on up under the roof. */
export function wallTop(house: House, s: Section, wall: Wall, u: number) {
  const r = roofShape(house, s),
    end =
      s.roof === 'gable' && (s.ridge === 'side') === (wall === 'left' || wall === 'right') && !roofJoin(house, s, wall);
  if (!end) return r.soffit;
  const f = wallFrame(s, wall),
    at = r.side ? f.origin[1] + f.along[1] * u : f.origin[0] + f.along[0] * u,
    half = (r.peak - r.eave) / r.k;
  return Math.max(r.soffit, r.soffit + (r.peak - FASCIA - r.soffit) * (1 - Math.abs(at - r.mid) / half));
}
const runsOf = (house: House, section: string, wall: Wall) =>
  openWalls(house).filter((w) => w.section === section && w.wall === wall);
/**
 * The whole flat wall around a point, as it looks from outside. Where two parts of the house are flush, such as an
 * addition as wide as the house, that's one wall. `shift` turns a distance along the other part's wall into one along this one.
 */
export function flatWall(house: House, section: string, wall: Wall, u: number) {
  const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1],
    here = wallFrame(sectionOf(house, section), wall);
  const flush = openWalls(house)
    .filter((w) => w.wall === wall && Math.abs(dot(w.frame.origin, here.out) - dot(here.origin, here.out)) < 0.01)
    .map((w) => {
      const shift = dot(w.frame.origin, here.along) - dot(here.origin, here.along);
      return { section: w.section, shift, u0: w.u0 + shift, u1: w.u1 + shift };
    });
  const own = flush.filter((w) => w.section === section);
  if (!own.length) return null;
  const first = own.reduce((a, b) => (distance(b, u) < distance(a, u) ? b : a));
  let { u0, u1 } = first;
  const parts = [first];
  for (let more = true; more;) {
    more = false;
    for (const w of flush)
      if (!parts.includes(w) && w.u0 < u1 + 0.02 && w.u1 > u0 - 0.02) {
        parts.push(w);
        u0 = Math.min(u0, w.u0);
        u1 = Math.max(u1, w.u1);
        more = true;
      }
  }
  return { u0, u1, parts };
}
const distance = (r: { u0: number; u1: number }, u: number) => Math.max(r.u0 - u, u - r.u1, 0);
/** Other things on the same wall, with the space each one covers. */
function neighbours(house: House, list: ItemList, item: Item, skip: number) {
  const out: { list: ItemList; item: Item; box: Box }[] = [],
    own = wallBox(house, list, item),
    parts = flatWall(house, item.section, item.wall, (own.u0 + own.u1) / 2)?.parts ?? [];
  for (const l of ['openings', 'details', 'porches'] as const)
    house[l].forEach((o, i) => {
      if ((l === list && i === skip) || o.wall !== item.wall || roofItem(l, o) || isFixed(o)) return;
      const part = o.section === item.section ? { shift: 0 } : parts.find((p) => p.section === o.section);
      if (!part) return;
      const b = wallBox(house, l, o);
      out.push({ list: l, item: o, box: { ...b, u0: b.u0 + part.shift, u1: b.u1 + part.shift } });
    });
  return out;
}
const meets = (a: Box, b: Box, gap: number) =>
  a.u0 < b.u1 + gap && a.u1 > b.u0 - gap && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;
const levelWith = (a: Box, b: Box) => a.y0 < b.y1 - 0.01 && a.y1 > b.y0 + 0.01;

/** The nearest line within reach, as how far to move to get onto it. */
function nearest<G>(from: number[], lines: { at: number; edge: number; guide: G }[], reach: number) {
  let best: { move: number; guide: G } | null = null;
  for (const l of lines) {
    const move = l.at - from[l.edge];
    if (Math.abs(move) <= Math.min(reach, Math.abs(best?.move ?? Infinity))) best = { move, guide: l.guide };
  }
  return best;
}

export interface Placed<T extends Item = Item> {
  item: T;
  guides: Guide[];
}
export interface PlaceOptions {
  /** Its own place in the list, when it's already on the house. */ skip?: number;
  /** How close counts as lined up. Zero turns lining up off. */ snap?: number;
  /** Round to this. */ grid?: number;
}

function onWall(
  house: House,
  list: ItemList,
  item: Item,
  spot: Extract<Spot, { on: 'wall' }>,
  { skip = -1, snap = 0.08, grid = 0.01 }: PlaceOptions,
): Placed | null {
  const runs = runsOf(house, spot.section, spot.wall);
  if (!runs.length) return null;
  const run = runs.reduce((a, b) => (distance(b, spot.u) < distance(a, spot.u) ? b : a)),
    s = sectionOf(house, spot.section);
  let next: Item = { ...item, section: spot.section, wall: spot.wall };
  if (list === 'details' && (next as Detail).type === 'downspout')
    (next as Detail).top = house.floorHeight + s.wallHeight;
  const box = wallBox(house, list, next),
    w = box.u1 - box.u0,
    h = box.y1 - box.y0,
    upright = !slidesOnly(list, next),
    others = neighbours(house, list, next, skip);
  const round = (n: number) => Math.round(n / grid) * grid,
    on = { on: 'wall' as const, section: spot.section, wall: spot.wall },
    guides: Guide[] = [];
  let u = round(spot.u - w / 2),
    y = upright ? round(spot.y - h / 2 - house.floorHeight) + house.floorHeight : box.y0;

  if (upright && snap) {
    // Tops line up with the tops of other windows and doors all round the house, and bottoms with other windows.
    const lines =
      list === 'openings'
        ? house.openings.flatMap((o, i) => {
            if (i === skip || o.type === 'garage' || sectionOf(house, o.section).detached !== s.detached) return [];
            const b = wallBox(house, list, o);
            return [
              { at: b.y1, edge: 1, guide: { ...on, y: b.y1 } },
              ...(o.type === 'window' ? [{ at: b.y0, edge: 0, guide: { ...on, y: b.y0 } }] : []),
            ];
          })
        : house.details.flatMap((d, i) => {
            if (i === skip || d.type !== (next as Detail).type) return [];
            const b = wallBox(house, list, d);
            return [{ at: b.y0, edge: 0, guide: { ...on, y: b.y0 } }];
          });
    const hit = nearest([y, y + h], lines, snap);
    if (hit) {
      y += hit.move;
      guides.push(hit.guide);
    }
  }
  if (snap) {
    const flat = flatWall(house, spot.section, spot.wall, u + w / 2) ?? run,
      middle = (flat.u0 + flat.u1) / 2,
      here = { u0: u, u1: u + w, y0: y, y1: y + h };
    const lines = [{ at: middle, edge: 0, guide: { ...on, u: middle } }];
    for (const o of others) {
      const c = (o.box.u0 + o.box.u1) / 2;
      // In line with what's above or below it, and steps in line with their door.
      if (list === 'porches' ? isDoor(o.item) : o.list !== 'porches' && !levelWith(here, o.box))
        lines.push({ at: c, edge: 0, guide: { ...on, u: c } });
      // As far from this end of the wall as a matching one is from the other end.
      if (o.list === list && 'type' in o.item && 'type' in next && o.item.type === next.type)
        lines.push({ at: 2 * middle - c, edge: 0, guide: { ...on, u: 2 * middle - c } });
    }
    const hit = nearest([u + w / 2], lines, snap);
    if (hit) {
      u += hit.move;
      guides.push(hit.guide);
    }
  }
  // Keep it on the wall.
  const edge = list === 'openings' ? 0.1 : 0,
    room = run.u1 - run.u0 - 2 * edge;
  u = w > room ? (run.u0 + run.u1 - w) / 2 : Math.min(Math.max(u, run.u0 + edge), run.u1 - edge - w);
  if (upright)
    y = Math.max(
      0.1,
      Math.min(y, Math.min(wallTop(house, s, spot.wall, u), wallTop(house, s, spot.wall, u + w)) - 0.05 - h),
    );
  next = shifted(list, next, u - box.u0, y - box.y0);
  // A guide only counts if the item ended up on it.
  const landed = guides.filter(
    (g) =>
      g.on !== 'wall' ||
      (g.u !== undefined
        ? Math.abs(u + w / 2 - g.u) < 0.002
        : Math.abs(y - g.y!) < 0.002 || Math.abs(y + h - g.y!) < 0.002),
  );
  return { item: next, guides: landed };
}

// ---- On the roof ----

/** The roof on top at a point, which way it slopes there and how steeply. */
export function roofFace(house: House, x: number, z: number) {
  let s: Section | undefined,
    top = topRoof(house, x, z).top;
  if (top(x, z) === -Infinity) {
    // not on the house: maybe on a separate garage
    s = house.sections.find((q) => q.detached && roofTop(house, q)(x, z) > -Infinity);
    if (!s) return null;
    top = roofTop(house, s);
  } else s = topRoof(house, x, z).s;
  const e = 0.01,
    slope = (dx: number, dz: number) => {
      const [a, b] = [top(x - dx, z - dz), top(x + dx, z + dz)];
      return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / (2 * e) : 0;
    };
  const gx = slope(e, 0),
    gz = slope(0, e);
  return {
    section: s,
    y: top(x, z),
    up: Math.abs(gx) > Math.abs(gz) ? ('x' as const) : ('z' as const),
    k: Math.hypot(gx, gz),
    falls: Math.sign(Math.abs(gx) > Math.abs(gz) ? -gx : -gz),
  };
}
const roofRect = (house: House, d: Detail) => {
  const s = sectionOf(house, d.section);
  return { x0: s.x + d.x, x1: s.x + d.x + d.width, z0: s.z + d.z, z1: s.z + d.z + d.depth };
};
const centreOf = (r: { x0: number; x1: number; z0: number; z1: number }) => ({
  x: (r.x0 + r.x1) / 2,
  z: (r.z0 + r.z1) / 2,
});
/** The real size of something lying on the roof. The plan stores its size as seen from above. */
export interface RoofSize {
  across: number;
  up: number;
}
export function roofSize(house: House, d: Detail): RoofSize {
  const c = centreOf(roofRect(house, d)),
    f = roofFace(house, c.x, c.z),
    slope = Math.hypot(1, f?.k ?? 0);
  return f?.up === 'x' ? { across: d.depth, up: d.width * slope } : { across: d.width, up: d.depth * slope };
}
function layOnRoof(house: House, d: Detail, x: number, z: number, size: RoofSize): Detail | null {
  const f = roofFace(house, x, z);
  if (!f) return null;
  const seen = size.up / Math.hypot(1, f.k),
    [width, depth] = f.up === 'x' ? [seen, size.across] : [size.across, seen];
  return {
    ...d,
    section: f.section.id,
    width: tidy(width),
    depth: tidy(depth),
    x: tidy(x - width / 2 - f.section.x),
    z: tidy(z - depth / 2 - f.section.z),
  };
}
/** Change the size of something on the roof without moving its middle. */
export function resizeOnRoof(house: House, d: Detail, size: RoofSize) {
  const c = centreOf(roofRect(house, d));
  return layOnRoof(house, d, c.x, c.z, size) ?? d;
}

function onRoofAt(
  house: House,
  item: Detail,
  size: RoofSize,
  spot: Extract<Spot, { on: 'roof' }>,
  { skip = -1, snap = 0.08, grid = 0.01 }: PlaceOptions,
): Placed<Detail> | null {
  const round = (n: number) => Math.round(n / grid) * grid,
    first = layOnRoof(house, item, spot.x, spot.z, size);
  if (!first) return null;
  const s = sectionOf(house, first.section),
    guides: Guide[] = [];
  let x = round(spot.x - s.x) + s.x,
    z = round(spot.z - s.z) + s.z;
  if (snap) {
    const same = house.details.flatMap((d, i) =>
      i !== skip && onRoof(d) && d.type === item.type && d.section === first.section && !roofedOver(house, d)
        ? [centreOf(roofRect(house, d))]
        : [],
    );
    const face = roofFace(house, x, z),
      mid = face?.up === 'x' ? [] : [s.x + s.width / 2];
    const a = nearest(
      [x],
      [...same.map((c) => c.x), ...mid].map((at) => ({ at, edge: 0, guide: { on: 'roof' as const, x: at } })),
      snap,
    );
    if (a) {
      x += a.move;
      guides.push(a.guide);
    }
    const b = nearest(
      [z],
      same.map((c) => ({ at: c.z, edge: 0, guide: { on: 'roof' as const, z: c.z } })),
      snap,
    );
    if (b) {
      z += b.move;
      guides.push(b.guide);
    }
  }
  const placed = layOnRoof(house, item, x, z, size);
  return placed && { item: placed, guides };
}

/** Put the middle of an item at a spot, lined up with its surroundings and kept on the wall. A vent changes type between wall and roof. */
export function placeAt<K extends ItemList>(
  house: House,
  list: K,
  item: Items[K],
  spot: Spot,
  opts: PlaceOptions & { size?: RoofSize } = {},
): Placed<Items[K]> | null {
  let it: Item = item;
  if (list === 'details') {
    const d = item as Detail;
    if (d.type === 'vent' && spot.on === 'wall') it = { ...d, type: 'wallVent', width: 0.2, depth: 0.2 };
    if (d.type === 'wallVent' && spot.on === 'roof') it = { ...d, type: 'vent', width: 0.3, depth: 0.3 };
    if (spot.on === 'roof') {
      if (!onRoof(it as Detail)) return null;
      const size = it !== item ? { across: 0.3, up: 0.3 } : (opts.size ?? roofSize(house, d));
      return onRoofAt(house, it as Detail, size, spot, opts) as Placed<Items[K]> | null;
    }
    if (onRoof(it as Detail)) return null;
  } else if (spot.on === 'roof') return null;
  return onWall(house, list, it, spot, opts) as Placed<Items[K]> | null;
}

/** The middle of an item, as a spot. */
export function spotOf(house: House, list: ItemList, item: Item): Spot {
  if (roofItem(list, item)) return { on: 'roof', ...centreOf(roofRect(house, item)) };
  const b = wallBox(house, list, item);
  return { on: 'wall', section: item.section, wall: item.wall, u: (b.u0 + b.u1) / 2, y: (b.y0 + b.y1) / 2 };
}

const ON_WALL: Partial<Record<Detail['type'], string>> = {
  lamp: 'an outside light',
  number: 'the house number',
  meter: 'the power meter',
  downspout: 'a downspout',
  wallVent: 'a vent',
};
/** Why an item can't be where it is, or null if it's fine. */
export function problem(house: House, list: ItemList, item: Item, skip = -1): string | null {
  if (isFixed(item)) return null;
  if (roofItem(list, item)) {
    const r = roofRect(house, item),
      m = 0.05,
      tops = [
        [r.x0 - m, r.z0 - m],
        [r.x1 + m, r.z0 - m],
        [r.x1 + m, r.z1 + m],
        [r.x0 - m, r.z1 + m],
        [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2],
      ].map(([x, z]) => roofFace(house, x, z));
    if (tops.some((t) => !t)) return 'It hangs over the edge of the roof.';
    const [a, b, c, d, mid] = tops.map((t) => t!.y);
    if (item.type === 'skylight' && !sectionOf(house, item.section).detached && roofedOver(house, item))
      return 'Another part of the roof covers it.';
    if (Math.abs(a + c - b - d) > 0.008 || Math.abs(a + b + c + d - 4 * mid) > 0.016)
      return 'It lies across a bend where two sides of the roof meet.';
    const hit = house.details.find((o, i) => {
      if (i === skip || !onRoof(o) || roofedOver(house, o)) return false;
      const q = roofRect(house, o);
      return q.x0 < r.x1 + m && q.x1 > r.x0 - m && q.z0 < r.z1 + m && q.z1 > r.z0 - m;
    });
    return hit ? `It overlaps another ${hit.type}.` : null;
  }
  const s = sectionOf(house, item.section),
    b = wallBox(house, list, item),
    edge = list === 'openings' ? 0.05 : 0,
    tight = 0.005,
    runs = runsOf(house, item.section, item.wall);
  if (!runs.some((r) => b.u0 >= r.u0 + edge - tight && b.u1 <= r.u1 - edge + tight)) {
    const widest = Math.max(0, ...runs.map((r) => r.u1 - r.u0));
    const flat = flatWall(house, item.section, item.wall, (b.u0 + b.u1) / 2);
    if (flat && flat.parts.length > 1 && b.u0 >= flat.u0 + edge - tight && b.u1 <= flat.u1 - edge + tight)
      return 'It crosses the joint where two parts of the house meet.';
    return !runs.length
      ? 'There is no outside wall here.'
      : b.u1 - b.u0 > widest - 2 * edge + tight
        ? 'It’s wider than this wall.'
        : 'It sticks out past the end of the wall.';
  }
  if (list === 'porches')
    return neighbours(house, list, item, skip).some(
      (o) => o.list === 'porches' && b.u0 < o.box.u1 - tight && b.u1 > o.box.u0 + tight,
    )
      ? 'It overlaps other steps.'
      : null;
  if (b.y1 > Math.min(wallTop(house, s, item.wall, b.u0), wallTop(house, s, item.wall, b.u1)) + tight)
    return 'It reaches above the top of the wall.';
  if (b.y0 < -tight) return 'It goes below the ground.';
  const hit = neighbours(house, list, item, skip).find(
    (o) => o.list !== 'porches' && meets(b, o.box, o.list === 'openings' && list === 'openings' ? 0.05 : -tight),
  );
  return hit
    ? `It overlaps ${isDoor(hit.item) ? 'a door' : hit.list === 'openings' ? 'a window' : (ON_WALL[(hit.item as Detail).type] ?? 'something else on the wall')}.`
    : null;
}

/** Distances worth showing: to whatever is next to it on each side, and up from the floor or the eaves. */
export function gaps(house: House, list: ItemList, item: Item, skip = -1): Gap[] {
  if (isFixed(item)) return [];
  if (roofItem(list, item)) {
    const r = roofRect(house, item),
      c = centreOf(r),
      f = roofFace(house, c.x, c.z);
    if (!f) return [];
    const q = roofShape(house, f.section).rect,
      slope = Math.hypot(1, f.k),
      out: Gap[] = [],
      add = (from: [number, number], to: [number, number], stretch = 1) => {
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]) * stretch;
        if (length > 0.03) out.push({ on: 'roof', from, to, length });
      };
    const joined = (w: Wall) => f.section.roof === 'gable' && roofJoin(house, f.section, w);
    if (f.up === 'z') {
      if (!joined('left')) add([r.x0, c.z], [q.x0, c.z]);
      if (!joined('right')) add([r.x1, c.z], [q.x1, c.z]);
      if (f.k > 0.02) add([c.x, f.falls < 0 ? r.z0 : r.z1], [c.x, f.falls < 0 ? q.z0 : q.z1], slope);
    } else {
      if (!joined('front')) add([c.x, r.z0], [c.x, q.z0]);
      if (!joined('back')) add([c.x, r.z1], [c.x, q.z1]);
      if (f.k > 0.02) add([f.falls < 0 ? r.x0 : r.x1, c.z], [f.falls < 0 ? q.x0 : q.x1, c.z], slope);
    }
    return out;
  }
  const b = wallBox(house, list, item),
    run = flatWall(house, item.section, item.wall, (b.u0 + b.u1) / 2);
  if (!run) return [];
  const beside = neighbours(house, list, item, skip).filter((o) =>
      list === 'porches' ? o.list === 'porches' : o.list === 'openings' && levelWith(b, o.box),
    ),
    y = (b.y0 + b.y1) / 2,
    u = (b.u0 + b.u1) / 2,
    floor = house.floorHeight,
    out: Gap[] = [];
  const left = Math.max(run.u0, ...beside.map((o) => o.box.u1).filter((v) => v <= b.u0 + 0.005)),
    right = Math.min(run.u1, ...beside.map((o) => o.box.u0).filter((v) => v >= b.u1 - 0.005));
  if (b.u0 - left > 0.03) out.push({ on: 'wall', from: [left, y], to: [b.u0, y], length: b.u0 - left });
  if (right - b.u1 > 0.03) out.push({ on: 'wall', from: [b.u1, y], to: [right, y], length: right - b.u1 });
  if (!slidesOnly(list, item) && b.y0 - floor > 0.03)
    out.push({ on: 'wall', from: [u, floor], to: [u, b.y0], length: b.y0 - floor });
  return out;
}

/** Steps in front of a door go along when the door moves. */
export function carrySteps(house: House, was: Opening, now: Opening) {
  if (!isDoor(was)) return;
  const p = house.porches.find(
    (q) =>
      q.section === was.section &&
      q.wall === was.wall &&
      q.offset <= was.offset + 0.02 &&
      q.offset + q.width >= was.offset + was.width - 0.02,
  );
  if (p)
    Object.assign(p, {
      section: now.section,
      wall: now.wall,
      offset: p.offset + now.offset + now.width / 2 - was.offset - was.width / 2,
    });
}
/** Is there a landing or porch in front of this door? */
export function hasSteps(house: House, o: Opening) {
  const f = wallFrame(sectionOf(house, o.section), o.wall),
    u = o.offset + o.width / 2,
    at = [0, 1].map((i) => f.origin[i] + f.along[i] * u + f.out[i] * 0.15);
  return house.porches.some((p) => {
    const g = wallFrame(sectionOf(house, p.section), p.wall),
      d = [at[0] - g.origin[0], at[1] - g.origin[1]],
      a = d[0] * g.along[0] + d[1] * g.along[1],
      b = d[0] * g.out[0] + d[1] * g.out[1];
    return a > p.offset - 0.02 && a < p.offset + p.width + 0.02 && b > 0 && b < p.depth;
  });
}
