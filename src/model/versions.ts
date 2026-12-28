import type {
  Content,
  CostItem,
  Detail,
  Doc,
  House,
  Item,
  ItemList,
  Items,
  Opening,
  Plan,
  Section,
  Version,
} from './types.ts';
import { ITEM_LISTS } from './types.ts';
import {
  onRoof,
  openWalls,
  overlaps,
  roofShape,
  roofTop,
  roofedOver,
  sectionRect,
  topRoof,
  unionArea,
  wallFrame,
} from './geometry.ts';

// The document holds the house as it is now plus every saved version of the plan. The rest of the app
// works on one of them at a time, opened as a plain plan: { name, units, property, house, sunroom, costs }.
export const CURRENT = 'current';
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
const text = (o: unknown) => JSON.stringify(o);
export const same = (a: unknown, b: unknown) => text(a) === text(b);

export function openVersion(doc: Doc, id = doc.active): Plan {
  const v = doc.versions.find((q) => q.id === id),
    items: Record<string, CostItem> = clone(doc.prices);
  for (const [k, qty] of Object.entries(v?.work.qty ?? {})) items[k] = { ...items[k], qty };
  return clone({
    name: doc.name,
    units: doc.units,
    property: doc.property,
    house: v?.house ?? doc.house,
    sunroom: v?.sunroom ?? { ...doc.sunroom, show: false },
    costs: {
      items,
      custom: v?.work.custom ?? [],
      labour: v?.work.labour ?? 0,
      contingency: doc.contingency,
      hst: doc.hst,
    },
  });
}

/** What belongs to one version. The lot and the prices are facts, so every version shares them. */
const own = (plan: Plan): Content => {
  const qty: Record<string, number> = {};
  for (const [k, v] of Object.entries(plan.costs.items)) if (v.qty !== undefined) qty[k] = v.qty;
  return clone({
    house: plan.house,
    sunroom: plan.sunroom,
    work: { qty, custom: plan.costs.custom, labour: plan.costs.labour },
  });
};
export const content = ({ house, sunroom, work }: Content): Content => ({ house, sunroom, work });

/** "New front" is followed by "New front 2", then "New front 3". */
export function nextName(name: string, taken: string[]) {
  const [, stem, n] = name.match(/^(.*?)(?: (\d+))?$/)!;
  let i = n ? Number(n) + 1 : 2;
  while (taken.includes(`${stem} ${i}`)) i++;
  return `${stem} ${i}`;
}
export function addVersion(doc: Doc, from: Content, name: string, now = new Date()): Doc {
  const made = now.toISOString(),
    taken = doc.versions.map((v) => v.name);
  const v: Version = {
    id: `v${now.getTime().toString(36)}${doc.versions.length}`,
    name: taken.includes(name) ? nextName(name, taken) : name,
    made,
    kept: false,
    ...clone(content(from)),
  };
  return { ...doc, versions: [...doc.versions, v], active: v.id };
}

/** Put an edited plan back. A saved version never changes: editing one starts a new version instead. */
export function commit(doc: Doc, plan: Plan, now?: Date): { doc: Doc; from?: string } {
  const prices: Doc['prices'] = {}; // a cleared price is dropped
  for (const [k, { price, product }] of Object.entries(plan.costs.items))
    if (price !== undefined || product)
      prices[k] = { ...(price !== undefined && { price }), ...(product && { product }) };
  const next: Doc = {
    ...doc,
    ...clone({
      name: plan.name,
      units: plan.units,
      property: plan.property,
      prices,
      contingency: plan.costs.contingency,
      hst: plan.costs.hst,
    }),
  };
  const mine = own(plan),
    i = doc.versions.findIndex((v) => v.id === doc.active),
    v = doc.versions[i];
  if (!v) {
    // the house as it is now: a corrected measurement carries over to every version
    if (same(doc.house, mine.house)) return { doc: next };
    return {
      doc: {
        ...next,
        house: mine.house,
        versions: doc.versions.map((q) => ({ ...q, house: follow(doc.house, mine.house, q.house) })),
      },
    };
  }
  if (same(content(v), mine)) return { doc: next };
  if (v.kept)
    return {
      doc: addVersion(
        next,
        mine,
        nextName(
          v.name,
          doc.versions.map((q) => q.name),
        ),
        now,
      ),
      from: v.name,
    };
  return { doc: { ...next, versions: doc.versions.with(i, { ...v, ...mine }) } };
}

/** Apply a correction made to the current house to a version of it, leaving alone whatever the version changes. */
export function follow(was: House, now: House, house: House): House {
  const carry = <T extends object>(a: T | undefined, b: T | undefined, c: T) => {
    const out = { ...c };
    for (const k of Object.keys(c) as (keyof T)[])
      if (typeof c[k] !== 'object' && a && b && same(a[k], c[k])) out[k] = b[k];
    return out;
  };
  const find = (h: House, id: string) => h.sections.find((s) => s.id === id),
    out = carry(was, now, house);
  out.sections = house.sections
    .filter((s) => find(now, s.id) || !same(s, find(was, s.id)))
    .map((s) => carry(find(was, s.id), find(now, s.id), s));
  out.sections.push(...now.sections.filter((s) => !find(was, s.id) && !find(house, s.id)));
  const ids = out.sections.map((s) => s.id);
  const items = <K extends ItemList>(k: K) => {
    // Items have no ids. One the version left alone is still identical to the old one, and takes its new values.
    const before = was[k] as Items[K][],
      current = now[k] as Items[K][],
      mine = house[k] as Items[K][];
    const left: (string | null)[] = before.map(text),
      after = current.length === before.length ? current : null;
    const kept = mine.flatMap((o) => {
      const i = left.indexOf(text(o));
      if (i < 0) return [o];
      left[i] = null;
      return after ? [after[i]] : current.some((q) => same(q, o)) ? [o] : [];
    });
    const added = after ? [] : current.filter((o) => !before.some((q) => same(q, o)));
    return [...kept, ...added].filter((o) => ids.includes(o.section));
  };
  out.openings = items('openings');
  out.porches = items('porches');
  out.details = items('details');
  return clone(out);
}

/** What an item is and where it stands on the lot, so it counts as the same one when it only belongs to another part of the house. */
function identity(house: House, o: Item) {
  const { section, ...rest } = o,
    s = house.sections.find((q) => q.id === section)!,
    mm = (n: number) => Math.round(n * 1000);
  if ('type' in o && (onRoof(o) || o.type === 'peakCap'))
    return text({ ...rest, x: mm(s.x + (o as Detail).x), z: mm(s.z + (o as Detail).z) });
  const f = wallFrame(s, o.wall);
  return text({
    ...rest,
    name: '',
    offset: 0,
    at: [mm(f.origin[0] + f.along[0] * o.offset), mm(f.origin[1] + f.along[1] * o.offset)],
  });
}
type Lists = { [K in ItemList]: Items[K][] };
const eachList = (pick: <K extends ItemList>(k: K) => Items[K][]): Lists => ({
  openings: pick('openings'),
  porches: pick('porches'),
  details: pick('details'),
});

export type Change = ReturnType<typeof compareHouses>;
/** What a version changes about the house as it is today. */
export function compareHouses(now: House, next: House) {
  const look = ({ name: _, ...s }: Section) => text(s),
    was = new Map(now.sections.map((s) => [s.id, look(s)]));
  const sections = new Set(next.sections.filter((s) => was.get(s.id) !== look(s)).map((s) => s.id));
  /** The items of `b` that `a` doesn't have. */
  const missing = (a: House, b: House) =>
    eachList(<K extends ItemList>(k: K) => {
      const left: (string | null)[] = a[k].map((o) => identity(a, o));
      return (b[k] as Items[K][]).filter((o) => {
        const i = left.indexOf(identity(b, o));
        if (i >= 0) left[i] = null;
        return i < 0;
      });
    });
  // `fresh` things have to be bought or built, and `gone` ones come out. `drawn` adds what sits on a changed part, to show with it.
  const fresh = missing(now, next),
    gone = missing(next, now);
  const drawn = eachList(<K extends ItemList>(k: K) =>
    (next[k] as Items[K][]).filter((o) => (fresh[k] as Items[K][]).includes(o) || sections.has(o.section)),
  );
  const attached = (h: House) => ({ ...h, sections: h.sections.filter((s) => !s.detached) }),
    area = (h: House) => h.sections.map(sectionRect);
  const a = attached(now),
    b = attached(next),
    before = openWalls(a);
  // Walls of the changed parts. `fresh` is the length with no outside wall there today; `kept` walls stay as they are.
  const walls = openWalls(b)
    .filter((w) => sections.has(w.section))
    .map((w) => {
      const on = before.filter((o) => o.wall === w.wall && overlaps(o.strip, w.strip)),
        x = w.frame.along[0] !== 0;
      const covered = on.reduce(
        (sum, o) =>
          sum +
          (x
            ? Math.min(o.strip.x1, w.strip.x1) - Math.max(o.strip.x0, w.strip.x0)
            : Math.min(o.strip.z1, w.strip.z1) - Math.max(o.strip.z0, w.strip.z0)),
        0,
      );
      const s = b.sections.find((q) => q.id === w.section)!,
        old = on.length === 1 ? a.sections.find((q) => q.id === on[0].section) : undefined;
      const added = Math.max(0, w.length - covered);
      return {
        ...w,
        height: s.wallHeight,
        fresh: added,
        kept: added < 0.02 && Boolean(old) && Math.abs(old!.wallHeight - s.wallHeight) < 0.02,
      };
    });
  // New holes in walls that already stand, and old holes in them to close up.
  const outside = openWalls(next),
    stands = (h: House, o: Opening) => {
      const s = h.sections.find((q) => q.id === o.section)!,
        f = wallFrame(s, o.wall),
        u = o.offset + o.width / 2;
      if (!sections.has(o.section))
        return outside.some((w) => w.section === o.section && w.wall === o.wall && u > w.u0 && u < w.u1); // it may have ended up indoors
      const at = [f.origin[0] + f.along[0] * u, f.origin[1] + f.along[1] * u];
      return walls.some(
        (w) =>
          w.kept &&
          w.wall === o.wall &&
          at[0] > w.strip.x0 &&
          at[0] < w.strip.x1 &&
          at[1] > w.strip.z0 &&
          at[1] < w.strip.z1,
      );
    };
  const hole = (h: House, o: Opening) => {
    const f = wallFrame(
        h.sections.find((q) => q.id === o.section)!,
        o.wall,
      ),
      i = f.along[0] ? 0 : 1,
      p = [o.offset, o.offset + o.width].map((u) => f.origin[i] + f.along[i] * u);
    return {
      line: `${o.wall} ${f.origin[1 - i].toFixed(2)}`,
      x0: Math.min(...p),
      x1: Math.max(...p),
      z0: h.floorHeight + o.sill,
      z1: h.floorHeight + o.sill + o.height,
    };
  };
  const cuts = fresh.openings.filter((o) => stands(next, o)),
    closed = gone.openings.filter((o) => stands(now, o)),
    holes = cuts.map((o) => hole(next, o));
  const patch = closed
    .map((o) => hole(now, o))
    .reduce((sum, c) => {
      const over = holes.filter((q) => q.line === c.line && overlaps(q, c, 0));
      return sum + unionArea([c, ...over]) - unionArea(over);
    }, 0);
  return {
    sections,
    drawn,
    fresh,
    gone,
    walls,
    cuts,
    closed,
    patch,
    floorAdded: Math.max(0, unionArea([...area(a), ...area(b)]) - unionArea(area(a))),
    any:
      sections.size > 0 ||
      ITEM_LISTS.some((k) => fresh[k].length || gone[k].length) ||
      next.sections.length < now.sections.length,
  };
}
/** Work the city wants a permit for. Swapping a light or a downspout isn't. */
export const needsPermit = (c: Change) =>
  c.sections.size > 0 ||
  c.fresh.openings.length > 0 ||
  c.fresh.porches.length > 0 ||
  c.closed.length > 0 ||
  c.fresh.details.some((d) => d.type === 'skylight');

/** Is this spot on today's roof under a higher roof in the new design? */
function covered(now: House, next: House, d: Detail) {
  const s = now.sections.find((q) => q.id === d.section)!,
    was = roofTop(now, s),
    x = s.x + d.x,
    z = s.z + d.z;
  return [0, 1].some((i) =>
    [0, 1].some(
      (j) => topRoof(next, x + i * d.width, z + j * d.depth).y > was(x + i * d.width, z + j * d.depth) + 0.01,
    ),
  );
}
/** Skylights in the current roof that a changed roof would cover, and how close it comes to the ones that stay. */
export function skylights(now: House, next: House, change: Change) {
  const covers = next.sections.filter((s) => change.sections.has(s.id) && !s.detached),
    spots = (h: House, type: string) =>
      h.details.filter((d) => d.type === type && !h.sections.find((s) => s.id === d.section)?.detached);
  const lost = spots(now, 'skylight').filter((d) => covered(now, next, d)).length,
    vents = spots(now, 'vent').filter((d) => covered(now, next, d)).length;
  let gap = Infinity;
  for (const d of spots(next, 'skylight')) {
    const s = next.sections.find((q) => q.id === d.section);
    if (!s || change.sections.has(s.id) || roofedOver(next, d)) continue;
    const own = roofShape(next, s);
    for (const c of covers) {
      const r = roofShape(next, c),
        top = roofTop(next, c),
        z = [s.z + d.z, s.z + d.z + d.depth];
      for (const x of [s.x + d.x, s.x + d.x + d.width])
        for (const q of z) {
          const y = top(x, q);
          if (y === -Infinity || !r.k) continue;
          gap = Math.min(gap, (own.at(x, q) - y) / r.k); // sideways distance to where the two roofs meet
        }
    }
  }
  return { lost, vents, gap };
}
