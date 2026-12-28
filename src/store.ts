import { create } from 'zustand';
import type { Detail, Doc, Item, ItemList, Items, Opening, Plan, Porch, Wall } from './model/types.ts';
import { type Geo, derive, onRoof, roofShape } from './model/geometry.ts';
import { loadDoc, normalizeDoc, normalizePlan, saveDoc } from './model/plan.ts';
import { type Change, CURRENT, addVersion, commit, compareHouses, nextName, openVersion } from './model/versions.ts';
import { type Rule, checkRules } from './model/rules.ts';
import { type Estimate, estimate } from './model/costs.ts';
import {
  carrySteps,
  hasSteps,
  isDoor,
  isFixed,
  placeAt,
  problem,
  roofFace,
  roofSize,
  spotOf,
} from './model/placement.ts';
import { TOOLS, type ToolId, nameOf } from './model/catalog.ts';
import type { Selection, Tool } from './scene/editor.ts';
import type { Options, Show, View } from './scene/scene.ts';

export type TabId = 'build' | 'front' | 'sunroom' | 'lot' | 'rules' | 'cost';
export interface Toast {
  id: number;
  text: string;
  undo?: boolean;
}

/** Everything worked out from the document. It's recalculated as a whole after each change. */
export interface Derived {
  plan: Plan;
  geo: Geo;
  today: { plan: Plan; geo: Geo };
  change: Change;
  rules: Rule[];
  cost: Estimate;
}
function work(doc: Doc): Derived {
  const plan = openVersion(doc),
    now = openVersion(doc, CURRENT),
    today = { plan: now, geo: derive(now) };
  const geo = derive(plan),
    change = compareHouses(now.house, plan.house);
  return { plan, geo, today, change, rules: checkRules(plan, geo, today, change), cost: estimate(plan, geo, change) };
}

interface State extends Derived {
  doc: Doc;
  past: Doc[];
  future: Doc[];
  tab: TabId;
  show: Show;
  look: Omit<Options, 'show'>;
  view: View;
  walking: boolean;
  tool: Tool | null;
  selection: Selection | null;
  hint: string | null;
  toast: Toast | null;
}

const loaded = loadDoc();
export const useStore = create<State>(() => ({
  doc: loaded.doc,
  ...work(loaded.doc),
  past: [],
  future: [],
  tab: 'build',
  show: loaded.doc.active === CURRENT ? 'now' : 'next',
  look: { dims: false, setbacks: false, month: 5, hour: 14 },
  view: 'bird',
  walking: false,
  tool: null,
  selection: null,
  hint: null,
  toast: null,
}));
const { getState: get, setState: set } = useStore;
saveDoc(loaded.doc);

// ---- Messages ----
let toastId = 0,
  toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, undo = false) {
  clearTimeout(toastTimer);
  const id = ++toastId;
  set({ toast: { id, text, undo } });
  toastTimer = setTimeout(
    () => {
      if (get().toast?.id === id) set({ toast: null });
    },
    undo ? 9000 : 5000,
  );
}
export const hideToast = () => set({ toast: null });

// ---- Changing the document ----
export const isCurrent = (doc: Doc) => doc.active === CURRENT;
export const versionName = (doc: Doc, id = doc.active) =>
  doc.versions.find((v) => v.id === id)?.name ?? 'Current house';

const HISTORY = 100;
let merging = { key: '', at: 0 };
/** Replace the document. Changes with the same `merge` key in quick succession, such as dragging a slider, undo as one. */
function put(next: Doc, extra: Partial<State> = {}, merge = '') {
  const { doc, past } = get(),
    joined = merge !== '' && merge === merging.key && Date.now() - merging.at < 1000 && past.length > 0;
  merging = { key: merge, at: Date.now() };
  set({ doc: next, ...work(next), past: joined ? past : [...past.slice(1 - HISTORY), doc], future: [], ...extra });
  saveDoc(next);
}
/** Change the open version. The plan given to `change` is a copy, so it can be changed in place. */
export function edit(
  change: (plan: Plan) => void,
  { merge, message, extra }: { merge?: string; message?: string; extra?: Partial<State> } = {},
) {
  const { doc, plan, show } = get(),
    copy = structuredClone(plan);
  change(copy);
  const { doc: next, from } = commit(doc, normalizePlan(copy));
  if (JSON.stringify(next) === JSON.stringify(doc)) {
    set({ ...work(doc), ...extra });
    return;
  }
  // Changing a version while looking at today's house would seem to do nothing.
  put(next, { ...(!isCurrent(next) && show === 'now' && { show: 'next' as const }), toast: null, ...extra }, merge);
  if (from) toast(`“${from}” is saved, so this change started “${versionName(next)}”.`, true);
  else if (message) toast(message, true);
}
function travel(to: 'past' | 'future') {
  const { doc, plan, past, future, selection } = get(),
    next = (to === 'past' ? past : future).at(-1);
  if (!next) return;
  const got = work(next),
    same =
      selection?.kind === 'item'
        ? got.plan.house[selection.list].length === plan.house[selection.list].length
        : got.plan.house.sections.some((s) => selection?.kind === 'part' && s.id === selection.id);
  merging = { key: '', at: 0 };
  set({
    doc: next,
    ...got,
    past: to === 'past' ? past.slice(0, -1) : [...past, doc],
    future: to === 'past' ? [...future, doc] : future.slice(0, -1),
    toast: null,
    tool: null,
    selection: same ? selection : null,
    ...(next.active !== doc.active && { show: isCurrent(next) ? ('now' as const) : ('next' as const) }),
  });
  saveDoc(next);
}
export const undo = () => travel('past'),
  redo = () => travel('future');

// ---- Versions ----
export function openIt(id: string) {
  const { doc, show, plan, view, walking } = get();
  if (id === doc.active) return;
  const next = { ...doc, active: id },
    got = work(next);
  set({
    doc: next,
    ...got,
    show: id === CURRENT ? 'now' : show === 'both' ? 'both' : 'next',
    tool: null,
    selection: null,
    toast: null,
  });
  saveDoc(next);
  if (got.plan.sunroom.show !== plan.sunroom.show && !walking)
    lookFrom(got.plan.sunroom.show || view === 'sunroom' || view === 'inside' ? 'bird' : view); // the sunroom is at the back, so turn to it
}
export function saveVersion() {
  const { doc } = get();
  put({ ...doc, versions: doc.versions.map((v) => (v.id === doc.active ? { ...v, kept: true } : v)) });
  toast(`Saved “${versionName(doc)}”. Your next change starts a new version, so this one stays as it is.`, true);
}
export function newVersion() {
  const { doc } = get(),
    next = addVersion(
      doc,
      { house: doc.house, sunroom: { ...doc.sunroom, show: false }, work: { qty: {}, custom: [], labour: 0 } },
      'New version',
    );
  put(next, { show: 'next', selection: null });
  toast(`Started “${versionName(next)}” from the current house.`, true);
}
export function renameVersion(text: string) {
  const { doc } = get(),
    name = text.trim().slice(0, 60),
    others = doc.versions.filter((v) => v.id !== doc.active).map((v) => v.name);
  if (!name || name === versionName(doc)) return;
  put({
    ...doc,
    versions: doc.versions.map((v) =>
      v.id === doc.active
        ? { ...v, name: [...others, 'Current house'].includes(name) ? nextName(name, others) : name }
        : v,
    ),
  });
}
export function deleteVersion() {
  const { doc } = get(),
    name = versionName(doc),
    rest = doc.versions.filter((v) => v.id !== doc.active),
    active = rest.at(-1)?.id ?? CURRENT;
  put({ ...doc, versions: rest, active }, { show: active === CURRENT ? 'now' : 'next', selection: null, tool: null });
  toast(`Deleted “${name}”.`, true);
}
export function importDoc(data: unknown) {
  const next = normalizeDoc(data);
  put(next, { show: isCurrent(next) ? 'now' : 'next', selection: null, tool: null });
  lookFrom('bird');
  toast('Plan imported.', true);
}

// ---- The view ----
/** The 3D view registers itself here, so buttons elsewhere can move its camera. */
export const stage: {
  goTo?: (v: View) => void;
  walk?: () => void;
  picture?: () => Promise<Blob | null>;
  cancelDrag?: () => boolean;
} = {};
export function lookFrom(view: View) {
  const { show, doc } = get();
  set({
    view,
    ...(show === 'now' && ['inside', 'sunroom'].includes(view) && !isCurrent(doc) && { show: 'next' as const }),
  });
  stage.goTo?.(view);
}
export const setShow = (show: Show) => set({ show });
export const setLook = (change: Partial<State['look']>) => set({ look: { ...get().look, ...change } });
export function setTab(tab: TabId) {
  const { show, doc } = get();
  set({ tab, tool: null, ...(tab === 'build' && show === 'now' && !isCurrent(doc) && { show: 'next' as const }) });
}

// ---- Building: adding, picking and moving things ----
const recent: Partial<Record<ToolId, Item>> = {}; // the next one starts at the size used last
export function pickTool(id: ToolId | null) {
  const { plan, doc, show, walking } = get();
  if (!id) return set({ tool: null, hint: null });
  const t = TOOLS[id],
    item = structuredClone(recent[id] ?? t.make(plan.house));
  if (walking) lookFrom('bird');
  set({
    tool: { id, name: t.name, list: t.list, on: t.on, item },
    selection: null,
    tab: 'build',
    hint: null,
    ...(show === 'now' && !isCurrent(doc) && { show: 'next' as const }),
  });
}
export const editTool = (change: (item: Item) => void) => {
  const { tool } = get();
  if (tool) {
    const item = structuredClone(tool.item);
    change(item);
    recent[tool.id as ToolId] = item;
    set({ tool: { ...tool, item } });
  }
};
export const select = (selection: Selection | null) =>
  set({ selection, tool: null, ...(selection && { tab: 'build' as const }) });
const swap = (plan: Plan, list: ItemList, i: number, item: Item) => {
  if (list === 'openings') carrySteps(plan.house, plan.house.openings[i], item as Opening);
  (plan.house[list] as Item[])[i] = item;
};

export function placeItem(list: ItemList, item: Item) {
  const { plan } = get(),
    i = plan.house[list].length;
  edit(
    (p) => {
      (p.house[list] as Item[]).push(item);
    },
    {
      message: `${nameOf(list, item)} added.`,
      extra: { tool: null, hint: null, selection: { kind: 'item', list, i }, tab: 'build' },
    },
  );
}
/** Without the mouse: put the tool's item on a wall or part of the roof, in the first spot where it fits. */
export function placeOn(target: { section: string; wall: Wall } | { roof: string }) {
  const {
    tool,
    plan: { house },
  } = get();
  if (!tool) return;
  const s = house.sections.find((q) => q.id === ('roof' in target ? target.roof : target.section))!,
    steps = [0.5, 0.3, 0.7, 0.15, 0.85, 0.4, 0.6, 0.2, 0.8, 0.1, 0.9],
    size =
      'roof' in target
        ? { across: (tool.item as { width: number }).width, up: (tool.item as { depth: number }).depth }
        : undefined;
  for (const a of steps)
    for (const b of 'roof' in target ? steps : [0.5]) {
      const box = 'section' in target ? (target.wall === 'front' || target.wall === 'back' ? s.width : s.depth) : 0,
        r = roofShape(house, s).rect,
        sill =
          'sill' in tool.item
            ? (tool.item as Opening).sill + (tool.item as Opening).height / 2 + house.floorHeight
            : 'height' in tool.item
              ? (tool.item as { height: number }).height
              : 1;
      const got = placeAt(
        house,
        tool.list,
        tool.item,
        'section' in target
          ? { on: 'wall', section: target.section, wall: target.wall, u: box * a, y: sill }
          : { on: 'roof', x: r.x0 + (r.x1 - r.x0) * a, z: r.z0 + (r.z1 - r.z0) * b },
        { snap: 0, size },
      );
      if (got && got.item.section === s.id && !problem(house, tool.list, got.item))
        return placeItem(tool.list, got.item);
    }
  toast(
    `There’s no free spot for it there. Make it smaller, or pick another ${'roof' in target ? 'part of the roof' : 'wall'}.`,
  );
}
export const moveItem = (list: ItemList, i: number, item: Item) => edit((p) => swap(p, list, i, item));
export function editItem<K extends ItemList>(
  list: K,
  i: number,
  change: (item: Items[K], plan: Plan) => void,
  merge = '',
) {
  edit((p) => change(p.house[list][i] as Items[K], p), { merge: merge && `${list}.${i}.${merge}` });
}
/** Slide a door or window along its wall by typing. Its steps go with it. */
export const slideItem = (list: ItemList, i: number, change: Partial<Opening>) =>
  edit((p) => swap(p, list, i, { ...p.house[list][i], ...change } as Item), { merge: `${list}.${i}.offset` });
/** Move the selected thing by a small step: right and up as seen by someone facing it. */
export function nudge(right: number, up: number) {
  const { selection: s, plan } = get();
  if (s?.kind !== 'item') return;
  const { house } = plan,
    item = house[s.list][s.i];
  if (!item || isFixed(item)) return;
  const spot = spotOf(house, s.list, item);
  if (spot.on === 'wall') {
    spot.u += right;
    spot.y += up;
  } else {
    const f = roofFace(house, spot.x, spot.z);
    if (!f) return;
    const turn = f.up === 'z' ? (f.falls < 0 ? 1 : -1) : f.falls < 0 ? -1 : 1;
    if (f.up === 'z') {
      spot.x += right * turn;
      spot.z -= up * f.falls;
    } else {
      spot.z += right * turn;
      spot.x -= up * f.falls;
    }
  }
  const got = placeAt(house, s.list, item, spot, { skip: s.i, snap: 0, grid: 0.001 });
  if (!got) return;
  const why = problem(house, s.list, got.item, s.i);
  if (why && !problem(house, s.list, item, s.i)) return toast(why);
  edit((p) => swap(p, s.list, s.i, got.item), { merge: `nudge.${s.list}.${s.i}` });
}
export function removeSelected() {
  const { selection: s, plan } = get();
  if (!s) return;
  if (s.kind === 'part') return removePart(s.id);
  const item = plan.house[s.list][s.i];
  if (item)
    edit(
      (p) => {
        p.house[s.list].splice(s.i, 1);
      },
      { message: `${nameOf(s.list, item)} removed.`, extra: { selection: null } },
    );
}
/** Pick up a copy of the selected thing, to put down somewhere else. */
export function copySelected() {
  const { selection: s, plan } = get();
  if (s?.kind !== 'item') return;
  let item: Item = structuredClone(plan.house[s.list][s.i]);
  if ('type' in item && onRoof(item)) {
    const size = roofSize(plan.house, item as Detail);
    item = { ...item, width: size.across, depth: size.up } as Detail;
  }
  const type = 'type' in item ? (item.type === 'wallVent' ? 'vent' : item.type) : 'steps',
    t = TOOLS[type as ToolId];
  if (!t) return;
  set({ tool: { id: type, name: t.name, list: t.list, on: t.on, item }, selection: null, hint: null });
}
export function addSteps(i: number) {
  const { plan } = get(),
    door = plan.house.openings[i];
  if (!isDoor(door) || hasSteps(plan.house, door)) return;
  const steps = TOOLS.steps.make(plan.house) as Porch,
    width = Math.max(1.2, door.width + 0.4);
  edit(
    (p) => {
      p.house.porches.push({
        ...steps,
        name: door.wall === 'front' ? 'Front steps' : door.wall === 'back' ? 'Back steps' : 'Side steps',
        section: door.section,
        wall: door.wall,
        width,
        offset: door.offset + door.width / 2 - width / 2,
        stepOffset: 0.15,
        stepWidth: width - 0.3,
      });
    },
    { message: 'Steps added.', extra: { selection: { kind: 'item', list: 'porches', i: plan.house.porches.length } } },
  );
}
export function addPart() {
  const { plan } = get(),
    m = plan.house.sections[0],
    id = `s${Date.now().toString(36)}`,
    peak = plan.house.floorHeight + m.wallHeight + 1.2;
  edit(
    (p) => {
      p.house.sections.push({
        id,
        name: 'New part',
        x: m.x,
        z: m.z + m.depth,
        width: 4,
        depth: 3,
        wallHeight: m.wallHeight,
        roof: 'gable',
        ridge: 'front',
        peak,
        matchPeak: false,
        overhangFront: 0.3,
        overhangBack: 0.3,
        overhangLeft: 0.3,
        overhangRight: 0.3,
        garage: false,
        detached: false,
      });
    },
    { message: 'Added a new part at the back.', extra: { selection: { kind: 'part', id } } },
  );
}
export function removePart(id: string) {
  const s = get().plan.house.sections.find((q) => q.id === id);
  if (!s || get().plan.house.sections.length < 2) return;
  edit(
    (p) => {
      const h = p.house;
      h.sections = h.sections.filter((q) => q.id !== id);
      h.openings = h.openings.filter((o) => o.section !== id);
      h.porches = h.porches.filter((o) => o.section !== id);
      h.details = h.details.filter((o) => o.section !== id);
    },
    { message: `Removed ${s.name}.`, extra: { selection: null } },
  );
}
if (loaded.updated) toast('Loaded the updated plan file. The changes you made here are kept.');
