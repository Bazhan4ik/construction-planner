import type { Opening, Plan, Porch, Section } from './types.ts';
import { entryParts } from './geometry.ts';

// The Front tab edits the front wall as a whole: a door unit in the middle, matching windows, and steps in line with the door.
// Anything that was moved off that pattern by hand in Build stays where it was put.
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

export function frontParts(plan: Plan) {
  const { house } = plan,
    section = house.sections.find((s) =>
      house.openings.some((o) => o.type === 'entry' && o.wall === 'front' && o.section === s.id),
    );
  if (!section) return null;
  const on = (o: Opening | Porch) => o.section === section.id && o.wall === 'front';
  const entry = house.openings.find((o) => o.type === 'entry' && on(o))!,
    all = house.openings.filter((o) => o.type === 'window' && on(o)).sort((a, b) => a.offset - b.offset),
    [a, b] = all;
  const pair =
    all.length === 2 &&
    near(a.offset, section.width - b.offset - b.width) &&
    near(a.width, b.width) &&
    near(a.height, b.height) &&
    near(a.sill, b.sill);
  const steps = house.porches.find(on) ?? null,
    door = entry.offset + entry.width / 2;
  return {
    section,
    entry,
    windows: pair ? all : [],
    steps,
    centred: near(door, section.width / 2),
    inLine: Boolean(steps) && near(steps!.offset + steps!.width / 2, door),
  };
}

export function readFront(plan: Plan) {
  const f = frontParts(plan);
  if (!f) return null;
  const {
      section: s,
      entry: e,
      windows: [w],
      steps: p,
    } = f,
    parts = entryParts(e);
  return {
    length: s.width,
    depth: s.depth,
    matchPeak: s.matchPeak,
    peak: s.peak,
    eaves: s.overhangLeft,
    lip: s.overhangFront,
    unitWidth: e.width,
    unitHeight: e.height,
    leaf: e.leaf,
    leafHeight: e.leafHeight,
    glass: e.glass,
    side: parts.side,
    top: parts.top,
    windowWidth: w?.width ?? 0,
    windowHeight: w?.height ?? 0,
    windowSill: w?.sill ?? 0,
    windowEdge: w?.offset ?? 0,
    panes: w?.panes ?? 1,
    landingWidth: p?.width ?? 0,
    landingDepth: p?.depth ?? 0,
    stepWidth: p?.stepWidth ?? 0,
    material: p?.material ?? 'concrete',
    stepRail: p?.stepRail ?? 'none',
  };
}
export type Front = NonNullable<ReturnType<typeof readFront>>;
export type FrontKey = Exclude<keyof Front, 'side' | 'top'>;

interface Editing {
  section: Section;
  entry: Opening;
  windows: Opening[];
  steps: Porch;
  edge: number;
}
const SET: { [K in FrontKey]: (f: Editing, v: Front[K]) => void } = {
  length: (f, v) => {
    f.section.width = v;
  },
  depth: (f, v) => {
    f.section.z += f.section.depth - v;
    f.section.depth = v;
  },
  matchPeak: (f, v) => {
    f.section.matchPeak = v;
  },
  peak: (f, v) => {
    f.section.peak = v;
  },
  lip: (f, v) => {
    f.section.overhangFront = v;
  },
  eaves: (f, v) => {
    f.section.overhangLeft = f.section.overhangRight = v;
  },
  unitWidth: (f, v) => {
    f.entry.offset += (f.entry.width - v) / 2;
    f.entry.width = v;
  },
  unitHeight: (f, v) => {
    f.entry.height = v;
  },
  leaf: (f, v) => {
    f.entry.leaf = v;
  },
  leafHeight: (f, v) => {
    f.entry.leafHeight = v;
  },
  glass: (f, v) => {
    f.entry.glass = v;
  },
  windowWidth: (f, v) => {
    const grow = v - f.windows[0].width;
    for (const w of f.windows) w.width = v;
    f.edge = Math.max(0, f.edge - grow / 2);
  },
  windowHeight: (f, v) => {
    for (const w of f.windows) w.height = v;
  },
  windowSill: (f, v) => {
    for (const w of f.windows) w.sill = v;
  },
  windowEdge: (f, v) => {
    f.edge = v;
  },
  panes: (f, v) => {
    for (const w of f.windows) w.panes = v;
  },
  landingWidth: (f, v) => {
    f.steps.offset += (f.steps.width - v) / 2;
    f.steps.width = v;
  },
  landingDepth: (f, v) => {
    f.steps.depth = v;
  },
  stepWidth: (f, v) => {
    f.steps.stepWidth = v;
  },
  material: (f, v) => {
    f.steps.material = v;
  },
  stepRail: (f, v) => {
    f.steps.stepRail = v;
  },
};
export function writeFront<K extends FrontKey>(plan: Plan, key: K, value: Front[K]) {
  const f = frontParts(plan);
  if (!f) return;
  if ((/^(window|panes)/.test(key) && !f.windows.length) || (/^(landing|step|material)/.test(key) && !f.steps)) return;
  const { section: s, entry: e, windows, steps: p } = f,
    now: Editing = { section: s, entry: e, windows, steps: p!, edge: windows[0]?.offset ?? 0 };
  SET[key](now, value);
  if (f.centred) e.offset = (s.width - e.width) / 2;
  if (windows.length) {
    windows[0].offset = now.edge;
    windows[1].offset = s.width - now.edge - windows[1].width;
  }
  if (p) {
    p.stepWidth = Math.min(p.stepWidth, p.width);
    if (f.inLine) {
      p.offset = e.offset + (e.width - p.width) / 2;
      p.stepOffset = (p.width - p.stepWidth) / 2;
    }
  }
}
