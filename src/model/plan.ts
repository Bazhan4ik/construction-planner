import filePlan from '../../house-plan.json' with { type: 'json' };
import type { CostItem, CustomCost, Detail, Doc, Opening, Plan, Porch, Section, Version, Wall } from './types.ts';
import { ENTRY, FASCIA } from './geometry.ts';
import { CURRENT, content, same } from './versions.ts';

const KEY = 'sunroom-planner'; // the app's first name: changing this would lose what's saved in browsers
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

/** Anything read from a file, which might be old or edited by hand. */
type Raw = any;

const SIDES: Wall[] = ['front', 'back', 'left', 'right'];
const CHOICES: Record<string, string[]> = {
  'property.zone': ['R1', 'R2', 'R3', 'R3A', 'R4', 'custom'],
  'property.cornerSide': ['none', 'left', 'right'],
  'sunroom.wall': ['front', 'back', 'left', 'right'],
  'sunroom.roof': ['shed', 'gable', 'flat'],
  'sunroom.foundation': ['piers', 'helical', 'frostwall', 'slab'],
  'sunroom.roofMaterial': ['panel', 'shingle', 'glass', 'polycarbonate'],
};
const SECTION: Section = {
  id: 's',
  name: 'Section',
  x: 0,
  z: 0,
  width: 4,
  depth: 4,
  wallHeight: 2.7,
  roof: 'gable',
  ridge: 'side',
  peak: 4.5,
  matchPeak: false,
  overhangFront: 0.3,
  overhangBack: 0.3,
  overhangLeft: 0.3,
  overhangRight: 0.3,
  garage: false,
  detached: false,
};
export const OPENING: Opening = {
  section: 'main',
  wall: 'front',
  type: 'window',
  offset: 1,
  sill: 0.9,
  width: 1.2,
  height: 1.2,
  bedroom: false,
  panes: 2,
  glass: 'plain',
  leaf: 0.914,
  leafHeight: 2.03,
};
export const PORCH: Porch = {
  name: 'Porch',
  section: 'main',
  wall: 'front',
  offset: 0,
  width: 2,
  depth: 1.5,
  height: 0.5,
  material: 'concrete',
  rails: true,
  railHeight: 0.95,
  stepOffset: 0.5,
  stepWidth: 1,
  stepRun: 0.28,
  stepRail: 'none',
  sideWalls: false,
};
// Fixtures seen in the photos: skylights and vents (x and z from the section's front left corner), and things on a wall.
export const DETAIL: Detail = {
  type: 'vent',
  section: 'main',
  wall: 'front',
  offset: 0,
  height: 0,
  x: 0,
  z: 0,
  width: 0.3,
  depth: 0.3,
  top: 0,
  run: 0,
  text: '',
};
const CUSTOM: CustomCost = { name: '', qty: 1, unit: 'each', price: 0 };

/** Copy only known keys with the right type, so an old or hand-edited file can't break the app. */
function fill<T>(base: T, input: Raw): T {
  if (Array.isArray(base)) return Array.isArray(input) ? (input as T) : clone(base);
  if (base && typeof base === 'object') {
    const out: Raw = {};
    for (const k of Object.keys(base)) out[k] = fill((base as Raw)[k], input?.[k]);
    return out;
  }
  if (typeof base === 'number') return Number.isFinite(input) ? input : base;
  return typeof input === typeof base ? input : base;
}

/** Plans saved by the first version had one overhang and a roof slope instead of four overhangs and a peak height. */
function upgrade(input: Raw): Raw {
  const h = input.house;
  if (!h || !Array.isArray(h.sections)) return input;
  const floor = Number.isFinite(h.floorHeight) ? h.floorHeight : 0;
  const sections = h.sections.map((s: Raw) => {
    if (!s || !Number.isFinite(s.overhang)) return s;
    const o = s.overhang,
      span = s.roof === 'hip' ? Math.min(s.width, s.depth) : s.ridge === 'front' ? s.width : s.depth;
    return {
      overhangFront: o,
      overhangBack: o,
      overhangLeft: o,
      overhangRight: o,
      peak: floor + s.wallHeight + FASCIA + ((span / 2 + o) * (s.pitch ?? 0)) / 12,
      ...s,
    };
  });
  return { ...input, house: { porches: [], details: [], foundationHeight: Math.max(0, floor - 0.12), ...h, sections } };
}

export function normalizePlan(input?: Raw): Plan {
  const { name, units, property, house, sunroom, costs } = filePlan as Raw,
    base: Plan = { name, units, property, house, sunroom, costs };
  const plan = fill(base, input && typeof input === 'object' ? upgrade(input) : {});
  const sections = plan.house.sections.filter((s: Raw) => s && typeof s === 'object');
  plan.house.sections = (sections.length ? sections : clone(base.house.sections)).map((s, i) => {
    const out = fill({ ...SECTION, id: `s${i}` }, s);
    for (const k of ['width', 'depth', 'wallHeight'] as const) out[k] = Math.max(0.5, out[k]);
    for (const k of ['overhangFront', 'overhangBack', 'overhangLeft', 'overhangRight'] as const)
      out[k] = Math.max(0, out[k]);
    if (!['gable', 'hip', 'flat'].includes(out.roof)) out.roof = 'gable';
    return out;
  });
  // "As high as the main roof" follows that roof if its height is corrected later.
  const tallest = Math.max(
    ...plan.house.sections.filter((s) => !s.matchPeak && !s.detached && s.roof !== 'flat').map((s) => s.peak),
  );
  for (const s of plan.house.sections)
    if (s.matchPeak) Number.isFinite(tallest) ? (s.peak = tallest) : (s.matchPeak = false);
  const ids = plan.house.sections.map((s) => s.id);
  plan.house.openings = plan.house.openings
    .filter((o) => o && ids.includes(o.section))
    .map((o) => {
      const out = fill(OPENING, o);
      out.panes = Math.min(8, Math.max(1, Math.round(out.panes)));
      if (out.type === 'entry') {
        // the door has to fit inside its unit
        const { frame, post, sill } = ENTRY;
        out.width = Math.max(0.9, out.width);
        out.height = Math.max(1.5, out.height);
        out.leaf = Math.min(Math.max(0.5, out.leaf), out.width - 2 * (frame + post));
        out.leafHeight = Math.min(Math.max(1.2, out.leafHeight), out.height - sill - post - frame);
      }
      return out;
    });
  plan.house.porches = plan.house.porches
    .filter((p) => p && ids.includes(p.section) && SIDES.includes(p.wall ?? 'front'))
    .map((p) => {
      const out = fill(PORCH, p);
      out.width = Math.max(0.3, out.width);
      out.depth = Math.max(0.3, out.depth);
      out.stepRun = Math.max(0.15, out.stepRun);
      out.railHeight = Math.max(0.4, out.railHeight);
      out.stepOffset = Math.min(Math.max(0, out.stepOffset), out.width - 0.3);
      out.stepWidth = Math.min(Math.max(0.3, out.stepWidth), out.width - out.stepOffset);
      return out;
    });
  plan.house.details = plan.house.details
    .filter((d) => d && ids.includes(d.section) && SIDES.includes(d.wall ?? 'front'))
    .map((d) => fill(DETAIL, d));
  plan.costs.custom = plan.costs.custom.filter(Boolean).map((c) => fill(CUSTOM, c));
  plan.costs.items = {};
  for (const [id, v] of Object.entries<Raw>(input?.costs?.items ?? {})) {
    const item: CostItem = {};
    if (Number.isFinite(v?.price)) item.price = v.price;
    if (Number.isFinite(v?.qty)) item.qty = v.qty;
    if (typeof v?.product === 'string') item.product = v.product;
    plan.costs.items[id] = item;
  }
  // Files from before versions existed always had a sunroom.
  plan.sunroom.show = typeof input?.sunroom?.show === 'boolean' ? input.sunroom.show : Boolean(input?.sunroom);
  if (!ids.includes(plan.sunroom.section)) plan.sunroom.section = ids[0];
  for (const [path, allowed] of Object.entries(CHOICES)) {
    const [a, b] = path.split('.'),
      into = plan as Raw;
    if (!allowed.includes(into[a][b])) into[a][b] = (base as Raw)[a][b];
  }
  plan.property.lotWidth = Math.max(3, plan.property.lotWidth);
  plan.property.lotDepth = Math.max(3, plan.property.lotDepth);
  const sr = plan.sunroom;
  for (const k of ['outer', 'left', 'right'] as const)
    if (!['glass', 'window', 'solid'].includes(sr.walls[k])) sr.walls[k] = 'glass';
  if (!['outer', 'left', 'right'].includes(sr.door.wall)) sr.door.wall = 'outer';
  sr.width = Math.max(1, sr.width);
  sr.projection = Math.max(1, sr.projection);
  sr.wallHeight = Math.max(1.5, sr.wallHeight);
  sr.floorHeight = Math.max(0, sr.floorHeight);
  sr.pitch = Math.max(0, sr.pitch);
  sr.kneeWall = Math.min(Math.max(0, sr.kneeWall), sr.wallHeight - 0.5);
  return plan;
}

/** The whole document: the current house, the saved versions of the plan, and the facts they share. */
export function normalizeDoc(input?: Raw): Doc {
  const raw = input && typeof input === 'object' ? input : {},
    costs = raw.costs ?? {},
    base = normalizePlan({ ...raw, sunroom: { ...raw.sunroom, show: false } });
  // A file from before versions existed holds one house with one sunroom idea.
  const list: Raw[] = Array.isArray(raw.versions)
    ? raw.versions
    : raw.sunroom
      ? [
          {
            id: 'sunroom',
            name: 'Sunroom idea',
            made: '2026-12-26T12:00:00.000Z',
            kept: true,
            sunroom: { ...raw.sunroom, show: true },
            work: {
              qty: Object.fromEntries(
                Object.entries(costs.items ?? {})
                  .filter(([, v]: Raw) => Number.isFinite(v?.qty))
                  .map(([k, v]: Raw) => [k, v.qty]),
              ),
              custom: costs.custom,
              labour: costs.labour,
            },
          },
        ]
      : [];
  const seen = new Set([CURRENT]);
  const versions: Version[] = list
    .filter((v) => v && typeof v === 'object' && typeof v.id === 'string' && !seen.has(v.id) && seen.add(v.id))
    .map((v) => {
      const qty = Object.entries<number>(v.work?.qty ?? {}).filter(([, n]) => Number.isFinite(n));
      const p = normalizePlan({
        ...raw,
        house: v.house ?? raw.house,
        sunroom: { ...raw.sunroom, show: false, ...v.sunroom },
        costs: { ...costs, items: {}, custom: v.work?.custom ?? [], labour: v.work?.labour ?? 0 },
      });
      return {
        id: v.id,
        name: typeof v.name === 'string' && v.name.trim() ? v.name.trim().slice(0, 60) : 'Version',
        made: Number.isNaN(Date.parse(v.made)) ? '2026-12-27T12:00:00.000Z' : v.made,
        kept: Boolean(v.kept),
        house: p.house,
        sunroom: p.sunroom,
        work: { qty: Object.fromEntries(qty), custom: p.costs.custom, labour: p.costs.labour },
      };
    })
    .sort((a, b) => Date.parse(a.made) - Date.parse(b.made));
  const prices: Doc['prices'] = {};
  for (const [k, v] of Object.entries(
    normalizePlan({ ...raw, costs: { ...costs, items: raw.prices ?? costs.items ?? {} } }).costs.items,
  ))
    if (v.price !== undefined || v.product)
      prices[k] = { ...(v.price !== undefined && { price: v.price }), ...(v.product && { product: v.product }) };
  const number = (...n: Raw[]): number => n.find(Number.isFinite);
  return {
    name: base.name,
    units: base.units,
    property: base.property,
    house: base.house,
    sunroom: base.sunroom,
    versions,
    prices,
    contingency: number(raw.contingency, base.costs.contingency),
    hst: number(raw.hst, base.costs.hst),
    active:
      raw.active === CURRENT || versions.some((v) => v.id === raw.active)
        ? raw.active
        : (versions.at(-1)?.id ?? CURRENT),
  };
}
export const defaultDoc = () => normalizeDoc(clone(filePlan));

/** When house-plan.json has been updated since the edits were saved, take what's new in the file and keep what was changed here. */
export function mergeDoc(mine: Doc, was: Doc, file: Doc): Doc {
  const pick = <T>(m: T, w: T, f: T) => (same(f, w) ? m : f);
  const deep = (m: Raw, w: Raw, f: Raw): Raw =>
    Object.fromEntries(
      Object.keys(f).map((k) => [
        k,
        f[k] && typeof f[k] === 'object' ? deep(m[k] ?? {}, w[k] ?? {}, f[k]) : (pick(m[k], w[k], f[k]) ?? f[k]),
      ]),
    );
  const out = {
    ...file,
    property: deep(mine.property, was.property, file.property),
    units: pick(mine.units, was.units, file.units),
    name: pick(mine.name, was.name, file.name),
    contingency: pick(mine.contingency, was.contingency, file.contingency),
    hst: pick(mine.hst, was.hst, file.hst),
    house: pick(mine.house, was.house, file.house),
    prices: { ...file.prices, ...mine.prices },
  };
  const find = (d: Doc, id: string) => d.versions.find((v) => v.id === id),
    versions: Version[] = [],
    copy = (v: Version, name: string): Version => ({ ...v, id: `${v.id}-mine`, name, kept: true });
  if (!same(mine.house, was.house) && !same(out.house, mine.house))
    versions.push(
      copy(
        {
          ...(mine.versions[0] ?? {}),
          id: 'house',
          made: new Date().toISOString(),
          house: mine.house,
          sunroom: mine.sunroom,
          work: { qty: {}, custom: [], labour: 0 },
        },
        'Current house, your changes',
      ),
    );
  for (const f of file.versions) {
    const w = find(was, f.id),
      m = find(mine, f.id),
      untouched = w && same(content(f), content(w));
    if (w && !m && untouched) continue; // deleted here
    if (m && w && !same(content(m), content(w))) {
      if (untouched) {
        versions.push(m);
        continue;
      }
      if (!same(content(m), content(f))) versions.push(copy(m, `${m.name}, your changes`));
    }
    versions.push(m && w && m.name !== w.name ? { ...f, name: m.name } : f);
  }
  versions.push(...mine.versions.filter((v) => !find(file, v.id)));
  return normalizeDoc({ ...out, versions, active: pick(mine.active, was.active, file.active) });
}

const stamp = JSON.stringify(filePlan);
// `npm start` picks a free port, and a browser keeps separate storage for each one. So the dev server
// also keeps the edits in saved-edits.json (see vite.config.js) and hands them to the page as it loads.
interface Saved {
  base: string;
  plan: Doc;
}
const server = (globalThis as Raw).sunroomSaved as Partial<Saved> | undefined;
const readLocal = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
};
let saved: Partial<Saved> | null = server?.plan ? server : readLocal(),
  timer: ReturnType<typeof setTimeout> | undefined;

export function loadDoc(from: { base?: string; plan?: unknown } | null = saved): { doc: Doc; updated: boolean } {
  if (!from?.plan) return { doc: defaultDoc(), updated: false };
  const mine = normalizeDoc(from.plan);
  if (from.base === stamp) return { doc: mine, updated: false };
  let was = defaultDoc();
  try {
    was = normalizeDoc(JSON.parse(from.base ?? ''));
  } catch {
    /* unreadable: every difference counts as a change made here */
  }
  return { doc: mergeDoc(mine, was, defaultDoc()), updated: true };
}
export function saveDoc(doc: Doc) {
  saved = { base: stamp, plan: doc };
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* storage blocked */
  }
  if (server) {
    clearTimeout(timer);
    timer = setTimeout(sendToServer, 250);
  }
}
function sendToServer() {
  clearTimeout(timer);
  timer = undefined;
  const body = JSON.stringify(saved); // the browser refuses `keepalive` for bodies over 64 KB
  fetch('/saved-edits', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: body.length < 60000,
  }).catch(() => {
    /* server stopped: the browser still has a copy */
  });
}
globalThis.addEventListener?.('pagehide', () => {
  if (timer) sendToServer();
});
