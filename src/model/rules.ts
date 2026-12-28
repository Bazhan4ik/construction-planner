import type { Opening, Plan, Wall } from './types.ts';
import { ITEM_LISTS } from './types.ts';
import { formatBoth, formatLength, formatArea } from './units.ts';
import { type Geo, entryParts, openWalls, roofShape, roofedOver, sectionRect } from './geometry.ts';
import { type Change, needsPermit, skylights } from './versions.ts';
import { hasSteps, isDoor, problem } from './placement.ts';
import { nameOf, whereIs } from './catalog.ts';

const ZONING = 'https://www.stthomas.ca/media/tusfdyjj/by-law-50-88-office-consolidation-nov-2026.pdf';
const OBC9 = 'https://www.ontario.ca/document/2024-building-code-compendium/part-9-housing-and-small-buildings';
const SB1 = 'https://www.ontario.ca/document/2024-building-code-compendium/sb-1-climatic-and-seismic-data';
const SB12 = 'https://www.ontario.ca/document/2024-building-code-compendium/sb-12-energy-efficiency-housing';
const PERMITS = 'https://www.stthomas.ca/living-in-st-thomas/building-and-renovating/building-permits/';
const PROCESS = 'https://www.stthomas.ca/living-in-st-thomas/building-and-renovating/permit-process/';
const DIG = 'https://www.stthomas.ca/living-in-st-thomas/building-and-renovating/call-before-you-dig/';
const ZONE_PAGE = 'https://www.stthomas.ca/business-development/planning-and-development/zoning-by-law/';

// By-law 50-88 (Nov 2026 consolidation), "Single Detached Dwelling" column of each zone's table.
interface ZoneLimits {
  ref: string;
  coverage: number;
  roofArea: number;
  front: number;
  rear: number;
  interiorSide: number;
  exteriorSide: number;
  height: number;
  garageExcluded?: boolean;
}
export const ZONES: Record<string, ZoneLimits> = {
  R1: {
    ref: 's. 5.4, Table 1',
    coverage: 35,
    roofArea: 50,
    front: 6,
    rear: 10.5,
    interiorSide: 1,
    exteriorSide: 4.5,
    height: 11,
  },
  R2: {
    ref: 's. 6.4, Table 1',
    coverage: 35,
    roofArea: 50,
    front: 6,
    rear: 9,
    interiorSide: 1,
    exteriorSide: 4,
    height: 11,
  },
  R3: {
    ref: 's. 7.4, Table 1',
    coverage: 35,
    roofArea: 50,
    front: 6,
    rear: 9,
    interiorSide: 1,
    exteriorSide: 4,
    height: 11,
  },
  R3A: {
    ref: 's. 7A.4, Table 1',
    coverage: 35,
    roofArea: 50,
    front: 6,
    rear: 7,
    interiorSide: 1,
    exteriorSide: 4,
    height: 11,
    garageExcluded: true,
  },
  R4: {
    ref: 's. 8.4, Table 1',
    coverage: 35,
    roofArea: 50,
    front: 6,
    rear: 9,
    interiorSide: 1,
    exteriorSide: 4,
    height: 11,
  },
};
export const zoneOf = (plan: Plan): ZoneLimits =>
  plan.property.zone === 'custom' ? { ref: 'numbers you entered', ...plan.property.custom } : ZONES[plan.property.zone];

/** The setback that applies on each side of the lot. */
export function requiredYards(plan: Plan): Record<Wall, number> {
  const z = zoneOf(plan),
    corner = plan.property.cornerSide;
  return {
    front: z.front,
    back: z.rear,
    left: corner === 'left' ? z.exteriorSide : z.interiorSide,
    right: corner === 'right' ? z.exteriorSide : z.interiorSide,
  };
}

// OBC 2024, Table 9.10.15.4: glass allowed as a % of the wall face, by distance to the lot line.
const LD = [1.2, 1.5, 2, 2.5, 3, 4, 6, 8, 10, 12, 16, 20, 25];
const FACE = [10, 15, 20, 25, 30, 40, 50, 100];
const PCT = [
  [8, 12, 21, 33, 55, 96, 100, 100, 100, 100, 100, 100, 100],
  [8, 10, 17, 25, 37, 67, 100, 100, 100, 100, 100, 100, 100],
  [8, 10, 15, 21, 30, 53, 100, 100, 100, 100, 100, 100, 100],
  [8, 9, 13, 19, 26, 45, 100, 100, 100, 100, 100, 100, 100],
  [7, 9, 12, 17, 23, 39, 88, 100, 100, 100, 100, 100, 100],
  [7, 8, 11, 15, 20, 32, 69, 100, 100, 100, 100, 100, 100],
  [7, 8, 10, 14, 18, 28, 57, 100, 100, 100, 100, 100, 100],
  [7, 8, 9, 11, 13, 18, 34, 56, 84, 100, 100, 100, 100],
];
const OVER_100 = [7, 7, 8, 9, 10, 12, 19, 28, 40, 55, 92, 100, 100];

function lerpAt(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++)
    if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys.at(-1)!;
}
export function glazingPercent(faceArea: number, distance: number) {
  if (distance < 1.2 - 1e-6) return 0;
  if (faceArea > 100) return lerpAt(LD, OVER_100, distance);
  return lerpAt(
    FACE,
    PCT.map((row) => lerpAt(LD, row, distance)),
    faceArea,
  );
}

const YARD_NAMES = { front: 'front', back: 'rear', left: 'left side', right: 'right side' };
export const facing = (side: Wall) => `facing the ${YARD_NAMES[side].replace(' side', '')} lot line`;
const EPS = 0.005;
const WALLS = { front: 'front wall', back: 'back wall', left: 'left wall', right: 'right wall' };

/** Largest room depth and width, keeping everything else the same, that zoning allows. */
export function limits(plan: Plan, geo: Geo) {
  const req = requiredYards(plan),
    z = zoneOf(plan),
    sr = plan.sunroom;
  const need = (s: Wall) => Math.min(req[s], Math.max(geo.before[s], 0));
  const lotSide = geo.walls.outer.faces;
  const room = geo.own[lotSide] + sr.projection - need(lotSide);
  const used = geo.coverageBefore - (z.garageExcluded ? geo.garageArea / geo.lotArea : 0);
  const area = Math.max(0, (z.coverage / 100 - used) * geo.lotArea);
  return { projection: Math.max(0, Math.min(room, area / sr.width)), area };
}

// Results that are only as good as the lot measurements.
const LOT_RULES = /yard$|^Lot coverage|^Total roof area|^Roof overhang|^Outside steps|lot line$/;

export type Status = 'fail' | 'warn' | 'todo' | 'pass';
export type RuleGroup = 'zoning' | 'code' | 'steps';
export interface Rule {
  group: RuleGroup;
  status: Status;
  title: string;
  detail: string;
  ref: string;
  url: string | null;
  usesLot: boolean;
  actual?: string;
  need?: string;
}

/** `today` is the current house ({ plan, geo }) and `change` is what this version changes about it. Without them, only the sunroom is checked. */
export function checkRules(
  plan: Plan,
  geo: Geo,
  today: { plan: Plan; geo: Geo } | null = null,
  change: Change | null = null,
): Rule[] {
  const u = plan.units,
    sr = plan.sunroom,
    building = Boolean(change?.sections.size),
    lot = plan.property,
    z = zoneOf(plan);
  const L = (m: number) => formatLength(m, u),
    B = (m: number) => formatBoth(m, u);
  const out: Rule[] = [];
  const add = (
    group: RuleGroup,
    status: Status,
    title: string,
    detail: string,
    ref: string,
    url: string | null,
    extra: { actual?: string; need?: string } = {},
  ) => out.push({ group, status, title, detail, ref, url, usesLot: LOT_RULES.test(title), ...extra });
  const zoning = `By-law 50-88, ${z.ref}`;
  const req = requiredYards(plan);
  // The new outside walls: the sunroom's, and those of any changed part of the house.
  const parts = building ? plan.house.sections.filter((s) => change!.sections.has(s.id) && !s.detached) : [],
    newWalls = building ? change!.walls.filter((w) => !w.kept) : [],
    newSteps = change ? geo.porches.filter((_, i) => change.fresh.porches.includes(plan.house.porches[i])) : [];
  const roomSides = sr.show ? Object.values(geo.walls).map((w) => w.faces) : [],
    sides = [...new Set([...roomSides, ...newWalls.map((w) => w.wall)])];
  const own = sides.length ? geo.yardsOf([...parts.map(sectionRect), ...(sr.show ? [geo.rect] : [])]) : null,
    before = (today?.geo ?? geo).before;

  // ---- Zoning ----
  if (!lot.measured)
    add(
      'zoning',
      'todo',
      'Measure the lot',
      'The lot size, the house’s position on it and the garage are estimates, so every result marked “estimated lot” can change. Your property survey has the real numbers. Enter them under Lot.',
      'Lot',
      null,
    );
  if (!lot.zoneConfirmed) {
    add(
      'zoning',
      'todo',
      'Confirm your zone',
      `These checks assume ${lot.zone === 'custom' ? 'the custom numbers you entered' : `zone ${lot.zone}`}. Look up your address on the city’s zoning map. If the code has a suffix, such as R1-28, that lot has its own numbers: pick “Special zone” and enter them.`,
      'City zoning map',
      ZONE_PAGE,
    );
  }
  for (const s of ['back', 'left', 'right', 'front'] as const) {
    if (!sides.includes(s)) continue;
    const actual = own![s],
      existing = before[s],
      deficient = existing < req[s] - EPS;
    const need = deficient ? existing : req[s];
    const name = YARD_NAMES[s];
    const title = `${name[0].toUpperCase()}${name.slice(1)} yard`;
    const values = { actual: B(actual), need: `at least ${B(need)}` };
    if (actual >= need - EPS) {
      add(
        'zoning',
        'pass',
        title,
        deficient
          ? 'The existing house is already closer than today’s minimum. An addition is allowed as long as it doesn’t go closer still, and this one doesn’t.'
          : 'Far enough from the lot line.',
        deficient ? 'By-law 50-88, s. 4.2.9.1' : zoning,
        ZONING,
        values,
      );
    } else {
      const fix = !roomSides.includes(s)
        ? `Pull that wall back ${L(need - actual)}`
        : s === geo.walls.outer.faces
          ? `Make the room ${L(need - actual)} shallower`
          : `Move or narrow the room by ${L(need - actual)}`;
      add(
        'zoning',
        'fail',
        title,
        `Too close to the ${name} lot line. ${fix}, or apply for a minor variance.`,
        zoning,
        ZONING,
        values,
      );
    }
  }
  const cov = z.garageExcluded ? geo.coverageNoGarage : geo.coverage;
  const covOver = (cov - z.coverage / 100) * geo.lotArea;
  add(
    'zoning',
    covOver > 0.05 ? 'fail' : 'pass',
    'Lot coverage',
    covOver > 0.05
      ? `Buildings would cover ${formatArea(covOver, u)} too much of the lot. Enclosed rooms count; an open porch doesn’t.`
      : `Room for another ${formatArea(-covOver, u)} of building.${change && change.floorAdded > 0.05 ? ` This version adds ${formatArea(change.floorAdded, u)}.` : ''}${z.garageExcluded ? ' R3A counts garages separately.' : ''}`,
    `${zoning}; s. 1.68`,
    ZONING,
    { actual: `${(cov * 100).toFixed(1)}%`, need: `at most ${z.coverage}%` },
  );
  add(
    'zoning',
    geo.roofShare * 100 > z.roofArea + 0.05 ? 'fail' : 'pass',
    'Total roof area',
    'All roofs on the lot, including overhangs, compared with the lot area.',
    `${zoning}; s. 1.106`,
    ZONING,
    { actual: `${(geo.roofShare * 100).toFixed(1)}%`, need: `at most ${z.roofArea}%` },
  );
  if (sr.show)
    add(
      'zoning',
      geo.height > z.height ? 'fail' : 'pass',
      'Sunroom height',
      'Measured from the ground, the way the by-law defines height.',
      `${zoning}; s. 1.56`,
      ZONING,
      { actual: B(geo.height), need: `at most ${B(z.height)}` },
    );

  for (const s of parts) {
    const r = roofShape(plan.house, s),
      high = s.roof === 'flat' ? r.eave : (r.eave + r.peak) / 2;
    add(
      'zoning',
      high > z.height ? 'fail' : 'pass',
      `${s.name}: roof height`,
      'The by-law measures a sloped roof halfway between its eaves and its peak.',
      `${zoning}; s. 1.56`,
      ZONING,
      { actual: B(high), need: `at most ${B(z.height)}` },
    );
  }

  const eaves = geo.yardsOf([...parts.map((s) => roofShape(plan.house, s).rect), ...(sr.show ? [geo.roofRect] : [])]);
  const tightEave = sides.filter((s) => eaves[s] < Math.min(req[s], before[s]) - 0.75 - EPS || eaves[s] < 0);
  if (sides.length)
    add(
      'zoning',
      tightEave.length ? 'fail' : 'pass',
      'Roof overhang',
      tightEave.length
        ? `The eaves reach too far into the ${tightEave.map((s) => YARD_NAMES[s]).join(' and ')} yard. They may extend at most ${B(0.75)} into a required yard.`
        : `Eaves may extend up to ${B(0.75)} into a required yard.`,
      'By-law 50-88, s. 4.2.2',
      ZONING,
    );

  for (const p of newSteps) {
    const st = geo.yardsOf([p.rect, p.stepRect]),
      allow = p.faces === 'back' ? 2.5 : 1.5,
      reach = req[p.faces] - allow;
    const bad =
      st[p.faces] < reach - EPS ||
      st.left < 0.5 - EPS ||
      st.right < 0.5 - EPS ||
      (p.faces !== 'back' && p.height > 1.25 && st[p.faces] < req[p.faces]);
    add(
      'zoning',
      bad ? 'fail' : 'pass',
      stepsTitle(p, 'Front steps and the lot line', 'distance to the lot line'),
      bad
        ? `The steps come too close to the lot line. Uncovered steps may extend ${B(allow)} into the required ${YARD_NAMES[p.faces]} yard, may be at most ${B(1.25)} high there, and must stay ${B(0.5)} from a side lot line.`
        : `Uncovered steps may extend ${B(allow)} into the required ${YARD_NAMES[p.faces]} yard.`,
      'By-law 50-88, s. 4.2.2',
      ZONING,
      { actual: `${B(st[p.faces])} from the lot line`, need: `at least ${B(reach)}` },
    );
  }

  if (sr.show && geo.stepRect) {
    const st = geo.yardsOf([geo.stepRect]),
      doorSide = geo.walls[sr.door.wall].faces;
    const allow = doorSide === 'back' ? 2.5 : 1.5;
    const tooFar = st[doorSide] < req[doorSide] - allow - EPS;
    const nearSide = (['left', 'right'] as const).some((s) => st[s] < 0.5 - EPS && sides.includes(s));
    const high = doorSide !== 'back' && sr.floorHeight > 1.25 && st[doorSide] < req[doorSide];
    add(
      'zoning',
      tooFar || nearSide || high ? 'fail' : 'pass',
      'Outside steps',
      tooFar || nearSide || high
        ? `The steps come too close to the lot line. Uncovered steps may extend ${B(allow)} into a required ${YARD_NAMES[doorSide]} yard, and must stay ${B(0.5)} from a side lot line.`
        : 'The steps and landing stay clear of the lot lines.',
      'By-law 50-88, s. 4.2.2',
      ZONING,
    );
  }

  // ---- Ontario Building Code ----
  fitRules();
  if (change?.fresh.openings.length) openingRules(change.fresh.openings);
  stepRules();
  if (building) partRules(change!);
  if (sr.show) roomRules();
  if (sr.show || (change && needsPermit(change))) paperwork();
  return out;

  function roomRules() {
    const houseFace = (s: Wall) =>
      plan.house.sections
        .filter((h) => !h.detached)
        .reduce(
          (a, h) => a + (['front', 'back'].includes(s) ? h.width : h.depth) * (h.wallHeight + plan.house.floorHeight),
          0,
        );
    const houseGlass = (s: Wall) =>
      plan.house.openings
        .filter(
          (o) =>
            o.wall === s &&
            !plan.house.sections.find((q) => q.id === o.section)?.detached &&
            ['window', 'patio'].includes(o.type) &&
            !geo.covered.includes(o),
        )
        .reduce((a, o) => a + o.width * o.height, 0);
    for (const w of Object.values(geo.walls)) {
      const dist = geo.own[w.faces];
      const total = houseFace(w.faces) + w.area;
      let allowed = dist < 1.2 - 1e-6 ? 0 : (glazingPercent(total, dist) / 100) * w.area;
      // Alternative (1)(c): all glass on that side of the building may total the distance squared.
      if (dist >= 1.2 - 1e-6)
        allowed = Math.max(allowed, Math.min(dist, geo.after[w.faces]) ** 2 - houseGlass(w.faces));
      const ok = w.glass <= allowed + 0.01;
      const title = `Glass ${facing(w.faces)}`;
      const values = {
        actual: `${formatArea(w.glass, u)}, ${B(Math.max(dist, 0))} from the lot line`,
        need: `at most ${formatArea(Math.min(Math.max(allowed, 0), w.area), u)}`,
      };
      add(
        'code',
        ok ? 'pass' : 'fail',
        title,
        ok
          ? 'Few enough windows for this distance. The limit stops a fire from spreading between lots.'
          : dist < 1.2 - 1e-6
            ? `Ordinary glass isn’t allowed within ${B(1.2)} of a lot line. Make this wall solid or move the room over.`
            : 'Too much glass for a wall this close to the lot line. Choose “solid with one window”, or move the wall farther away.',
        'OBC 2024, 9.10.15.4',
        OBC9,
        values,
      );
      if (dist < 1.2 - 1e-6)
        add(
          'code',
          'warn',
          `Fire-rated wall ${facing(w.faces)}`,
          `A wall within ${B(1.2)} of the lot line needs a 45-minute fire rating${dist < 0.6 ? ', and non-combustible cladding because it is within 0.6 m' : ''}. Standard sunroom panels usually don’t have one.`,
          'OBC 2024, 9.10.15.5',
          OBC9,
        );
    }
    if (geo.covered.length) {
      const bed = geo.covered.some((o) => o.bedroom);
      add(
        'code',
        bed ? 'fail' : 'warn',
        bed ? 'Bedroom window covered' : 'Windows or doors open into the sunroom',
        bed
          ? 'The sunroom encloses a bedroom window. Bedrooms generally need a window or door that opens directly outside for escape. Move the room, or give that bedroom another way out.'
          : `${geo.covered.length} existing opening${geo.covered.length > 1 ? 's' : ''} will face into the sunroom instead of outside. Make sure those rooms still have enough daylight and fresh air, and that no vents end up inside.`,
        'OBC 2024, 9.9.10.1 and 9.7.2.3',
        OBC9,
      );
    }
    if (geo.clipped.length)
      add(
        'code',
        'fail',
        'Roof runs into a window',
        'The sunroom roof crosses an existing window. Lower the roof or move the room.',
        'Buildability',
        null,
      );
    const attachGap = geo.soffit - geo.roofTop;
    if (attachGap < 0)
      add(
        'code',
        'warn',
        'Roof meets the house above its eaves',
        `The top of the sunroom roof is ${L(-attachGap)} higher than the underside of the house eaves. Lower the slope or walls, or plan to tie the roofs together.`,
        'Buildability',
        null,
      );
    if (sr.offset < -EPS || sr.offset + sr.width > geo.frameLength + EPS)
      add(
        'code',
        'warn',
        'Room is wider than the house wall',
        'Part of the sunroom sticks out past the wall it’s attached to, so that end has nothing to attach to.',
        'Buildability',
        null,
      );
    const overlap = plan.house.sections.some(
      (s) =>
        s !== geo.host &&
        geo.rect.x0 < s.x + s.width - EPS &&
        geo.rect.x1 > s.x + EPS &&
        geo.rect.z0 < s.z + s.depth - EPS &&
        geo.rect.z1 > s.z + EPS,
    );
    if (geo.blockedPorches.length)
      add(
        'code',
        'warn',
        'Porch or steps in the way',
        `The sunroom would replace: ${geo.blockedPorches.map((p) => p.name.toLowerCase()).join(', ')}. Any door there still needs a safe way out.`,
        'Buildability',
        null,
      );
    if (overlap)
      add(
        'code',
        'fail',
        'Room overlaps the house',
        'The sunroom runs into another part of the house. Move it along the wall or make it smaller.',
        'Buildability',
        null,
      );

    const lowest = sr.wallHeight,
      share = geo.shareAbove(2.3);
    const ceiling = lowest < 2.1 - EPS ? 'fail' : share < 0.75 ? 'warn' : 'pass';
    add(
      'code',
      ceiling,
      'Ceiling height',
      ceiling === 'fail'
        ? `The ceiling must be at least ${B(2.1)} everywhere.`
        : ceiling === 'warn'
          ? `Fine as a general finished room. If the city treats it as a living or dining room, 75% of the floor needs ${B(2.3)}; you have ${Math.round(share * 100)}%.`
          : 'High enough for a living space.',
      'OBC 2024, 9.5.3.1',
      OBC9,
      { actual: `${B(lowest)} at the lowest wall`, need: `at least ${B(2.1)}` },
    );

    if (sr.foundation === 'slab')
      add(
        'code',
        'fail',
        'Foundation depth',
        `A plain slab sits above the frost and can heave away from the house. Use piers or a frost wall ${B(1.2)} deep, or have an engineer design an insulated slab.`,
        'OBC 2024, 9.12.2.2',
        OBC9,
      );
    else
      add(
        'code',
        sr.foundationDepth < 1.2 - EPS ? 'fail' : 'pass',
        'Foundation depth',
        sr.foundation === 'helical'
          ? 'Helical piles also need an installer’s engineered design. Ask Building Services what they want submitted.'
          : 'For clay or unknown soil. Building Services can confirm the local frost depth, which may require going deeper.',
        'OBC 2024, 9.12.2.2',
        OBC9,
        { actual: B(sr.foundationDepth), need: `at least ${B(1.2)}` },
      );

    if (sr.floorHeight > 0.6)
      add(
        'code',
        sr.guards ? 'pass' : 'fail',
        'Guards at the steps',
        `The floor is more than ${B(0.6)} above the ground, so the landing needs a guard at least ${B(sr.floorHeight > 1.8 ? 1.07 : 0.9)} high.`,
        'OBC 2024, 9.8.8',
        OBC9,
      );
    if (geo.steps.risers > 1)
      add(
        'code',
        geo.steps.rise < 0.125 ? 'warn' : 'pass',
        'Step height',
        `The model uses ${geo.steps.risers} equal risers. Each must be between ${B(0.125)} and ${B(0.2)}.`,
        'OBC 2024, 9.8.4.1',
        OBC9,
        { actual: B(geo.steps.rise), need: `at most ${B(0.2)}` },
      );
    if (sr.kneeWall < 0.9 && sr.floorHeight + sr.kneeWall > 1.8)
      add(
        'code',
        'warn',
        'Opening windows',
        'The windows are low inside and high above the ground. Any that open need a guard or a limiter that stops them at 100 mm.',
        'OBC 2024, 9.8.8.1',
        OBC9,
      );

    const roofWidth = Math.min(sr.projection + sr.overhang, sr.width + 2 * sr.overhang);
    const snow = Math.max(1, (roofWidth <= 4.3 ? 0.45 : 0.55) * 1.4 + 0.4);
    const kpa = (n: number) => `${n.toFixed(2)} kPa (${Math.round(n * 20.885)} lb/sq ft)`;
    add(
      'code',
      !sr.roofRating ? 'todo' : sr.roofRating < snow - EPS ? 'fail' : 'pass',
      'Snow load on the roof',
      !sr.roofRating
        ? 'Ask the sunroom or roof supplier for the rated snow load and enter it under Sunroom. Snow sliding or drifting off the house roof can need more, so have the designer confirm.'
        : 'Basic snow load only. Snow sliding or drifting off the house roof can need more, so have the designer confirm.',
      'OBC 2024, 9.4.2.2; SB-1, St. Thomas (Ss 1.4, Sr 0.4)',
      SB1,
      { actual: sr.roofRating ? kpa(sr.roofRating) : 'not entered', need: `at least ${kpa(snow)}` },
    );
    if (sr.heated)
      add(
        'code',
        'todo',
        'Energy rules for a heated room',
        'Ontario has a specific rule for one-storey sunroom additions. Ask the supplier for the U-values: doors, windows and walls at most 1.4 (1.2 if the house has electric heat), and the roof at most 2.6.',
        'OBC 2024, SB-12, 3.1.1.11.(3)',
        SB12,
      );
  }

  function paperwork() {
    const digging = sr.show || building || newSteps.length > 0;
    add(
      'steps',
      'todo',
      'Get a building permit before starting',
      `The city requires a permit for additions and for changes to the structure, and a new hole for a window or door is one.${change?.fresh.openings.length && !digging ? ' Putting a new window in an existing hole of the same size may not need one, so ask.' : ''} Apply through Cloudpermit. Starting early doubles the fee. Building Services: 519-633-2560.`,
      'City of St. Thomas; By-law 150-2016',
      PERMITS,
    );
    if (digging)
      add(
        'steps',
        'todo',
        'Call before you dig',
        'Ontario law requires a utility locate before any digging, including post holes. Ontario One Call: 1-800-400-2255.',
        'City of St. Thomas',
        DIG,
      );
    const ask = (
      key: 'regulatedArea' | 'heritage' | 'easement' | 'septic',
      title: string,
      unknown: string,
      yes: string,
    ) => {
      if (!digging && key !== 'heritage') return;
      if (lot[key] === 'no') return;
      add(
        'steps',
        lot[key] === 'yes' ? 'warn' : 'todo',
        title,
        lot[key] === 'yes' ? yes : unknown,
        'City permit process',
        PROCESS,
      );
    };
    ask(
      'regulatedArea',
      'Conservation authority',
      'Find out if the property is near a creek, ravine or floodplain. If so, Kettle Creek or Catfish Creek Conservation Authority may need to approve the work.',
      'You said the property is near a creek, ravine or floodplain. Contact the conservation authority before applying for the permit.',
    );
    ask(
      'heritage',
      'Heritage property',
      'Find out if the house is heritage-designated or in the downtown heritage district.',
      'You said this is a heritage property. It needs heritage approval before a permit is issued.',
    );
    ask(
      'easement',
      'Easements',
      'Check the property survey for easements. You usually can’t build on one.',
      'You said there is an easement. Keep the new work and its foundation off it, or get written clearance.',
    );
    ask(
      'septic',
      'Septic system',
      'Confirm the house is on city sewers. A septic tank or bed limits where you can build.',
      'You said there is a septic system. Confirm the required distances with Building Services.',
    );
    if (sr.show || building || change?.fresh.details.some((d) => d.type === 'lamp'))
      add(
        'steps',
        'todo',
        'Electrical work',
        'New outlets, lights or heating need a separate notification to, and inspection by, the Electrical Safety Authority.',
        'Electrical Safety Authority',
        'https://esasafe.com',
      );
    add(
      'steps',
      'todo',
      'Book inspections',
      'Request each inspection on the permit’s list 24 to 48 hours ahead, before covering the work. Inspection line: 519-631-9587.',
      'City of St. Thomas',
      'https://www.stthomas.ca/living-in-st-thomas/building-and-renovating/inspections/',
    );
  }

  /** Anything placed by hand, or left over after a wall changed, has to fit where it is. */
  function fitRules() {
    const { house } = plan,
      bad = { opening: [] as string[], other: [] as string[] };
    for (const list of ITEM_LISTS)
      house[list].forEach((o, i) => {
        const why = problem(house, list, o, i);
        if (!why) return;
        if ('type' in o && o.type === 'skylight' && roofedOver(house, o)) return; // reported as covered by the new roof
        bad[list === 'openings' ? 'opening' : 'other'].push(
          `${nameOf(list, o)}, ${whereIs(house, list, o)}: ${why[0].toLowerCase()}${why.slice(1)}`,
        );
      });
    if (bad.opening.length)
      add('code', 'fail', 'Windows and doors that don’t fit', bad.opening.join(' '), 'Buildability', null);
    if (bad.other.length) add('code', 'warn', 'Other things that don’t fit', bad.other.join(' '), 'Buildability', null);
  }

  function glassOf(o: Opening) {
    return o.type === 'entry'
      ? o.width * o.height - o.leaf * o.leafHeight
      : ['window', 'patio'].includes(o.type)
        ? o.width * o.height
        : 0;
  }

  /** Building Code checks for every new window and door, wherever it is on the house. */
  function openingRules(fresh: Opening[]) {
    const { house } = plan,
      H = house.floorHeight,
      attached = house.sections.filter((s) => !s.detached),
      ids = attached.map((s) => s.id),
      place = (o: Opening) => whereIs(house, 'openings', o);
    const entries = fresh.filter((o) => o.type === 'entry');
    entries.forEach((o, i) => {
      const s = house.sections.find((q) => q.id === o.section)!,
        g = entryParts(o),
        ok = o.leaf >= 0.81 - EPS && o.leafHeight >= 1.98 - EPS,
        which = i ? `, door ${i + 1}` : '';
      add(
        'code',
        ok ? 'pass' : 'fail',
        `Front door size${which}`,
        ok
          ? `The door in the middle of the ${L(o.width)} unit is wide and tall enough for a main entrance.`
          : 'The door in the middle of the unit is too small for a main entrance. Make the door bigger and the glass beside it narrower.',
        'OBC 2024, 9.5.5.1',
        OBC9,
        { actual: `${L(o.leaf)} × ${L(o.leafHeight)}`, need: `at least ${L(0.81)} × ${L(1.98)}` },
      );
      add(
        'code',
        g.side > 0.5 ? 'todo' : 'pass',
        `Glass beside the door${which}`,
        g.side > 0.5
          ? `Side glass wider than ${B(0.5)} that could be mistaken for a door has to be safety glass. Ask for tempered or laminated glass.`
          : `Safety glass is only required when the side glass is wider than ${B(0.5)}. Tempered glass is still a good idea next to a door.`,
        'OBC 2024, 9.6.1.4',
        OBC9,
        { actual: `${L(g.side)} on each side`, need: `safety glass over ${L(0.5)}` },
      );
      if (o.sill + o.height > s.wallHeight - 0.1)
        add(
          'code',
          'warn',
          `Glass above the door and the ceiling${which}`,
          `The door unit reaches ${L(o.sill + o.height)} above the floor. The eaves are only ${L(s.wallHeight)} above it, so a flat ceiling at that height would cut across the top glass. Measure the ceiling inside, then make the unit shorter or plan a higher or sloped ceiling there.`,
          'Buildability',
          null,
        );
    });
    if (fresh.some((o) => o.type !== 'garage' && ids.includes(o.section) && H + o.sill < 2))
      add(
        'code',
        'todo',
        'Break-in resistance',
        'Ask the supplier to confirm two things. Outside doors need a deadbolt with a bolt at least 25 mm long, or a Grade 10 security rating. Windows within 2 m of the ground need the forced-entry rating in the CSA A440 window standard.',
        'OBC 2024, 9.7.5.2 and 9.7.5.3',
        OBC9,
      );

    // Glass near a lot line, counted over the whole side of the house.
    const walls = openWalls({ ...house, sections: attached });
    for (const side of ['front', 'back', 'left', 'right'] as const) {
      if (!fresh.some((o) => o.wall === side && ids.includes(o.section) && glassOf(o) > 0)) continue;
      const on = house.openings.filter((o) => o.wall === side && ids.includes(o.section) && glassOf(o) > 0),
        glass = on.reduce((a, o) => a + glassOf(o), 0);
      const area = walls
        .filter((w) => w.wall === side)
        .reduce((a, w) => a + w.length * (house.sections.find((s) => s.id === w.section)!.wallHeight + H), 0);
      const reach = geo.yardsOf(on.map((o) => sectionRect(house.sections.find((s) => s.id === o.section)!))),
        d = reach[side],
        allowed = d < 1.2 - 1e-6 ? 0 : Math.min(area, Math.max((glazingPercent(area, d) / 100) * area, d * d)),
        ok = glass <= allowed + 0.01;
      add(
        'code',
        ok ? 'pass' : 'fail',
        `Glass ${facing(side)}`,
        ok
          ? 'Few enough windows for this distance. The limit stops a fire from spreading between lots.'
          : d < 1.2 - 1e-6
            ? `Ordinary windows aren’t allowed within ${B(1.2)} of a lot line. Put the window on another wall.`
            : 'Too much glass for a wall this close to the lot line. Use smaller or fewer windows on this side.',
        'OBC 2024, 9.10.15.4',
        OBC9,
        { actual: `${formatArea(glass, u)}, ${B(d)} from the lot line`, need: `at most ${formatArea(allowed, u)}` },
      );
    }

    // Way out of a bedroom: the part that opens is about one pane.
    const beds = fresh.filter((o) => o.bedroom && o.type === 'window');
    beds.forEach((o, i) => {
      const w = o.width / Math.max(1, o.panes),
        h = o.height,
        ok = w * h >= 0.35 && Math.min(w, h) >= 0.38,
        low = o.sill <= 1 + EPS;
      add(
        'code',
        ok && low ? 'pass' : 'warn',
        beds.length > 1 ? `Bedroom window for escape, ${i + 1}` : 'Bedroom window for escape',
        `${place(o)[0].toUpperCase()}${place(o).slice(1)}. ${!ok ? 'One opening pane looks too small to climb out of. Make the window bigger or use fewer panes. ' : ''}${!low ? `The bottom is more than ${B(1)} above the floor, which is only allowed in a basement. ` : ''}Every floor with a bedroom needs one window like this, unless a door on that floor leads outside. The clear opening has to be at least 0.35 m², at least 38 cm each way, and open without tools. Ask the supplier for the size of the clear opening.`,
        'OBC 2024, 9.9.10.1',
        OBC9,
        {
          actual: `one pane ${L(w)} × ${L(h)}, ${L(o.sill)} above the floor`,
          need: `at least 0.35 m², at most ${L(1)} above the floor`,
        },
      );
    });

    const high = fresh.filter((o) => isDoor(o) && o.type !== 'garage' && H + o.sill > 0.2 && !hasSteps(house, o));
    if (high.length)
      add(
        'code',
        'warn',
        'Door without steps',
        `${high.map((o) => `${nameOf('openings', o)}, ${place(o)}`).join('; ')}: the floor is ${L(H)} above the ground and nothing is planned in front of it. The 3D view shows a plain step to stand in for it. Select the door in Build and add steps. A front door needs a landing at the top. A side or back door can go without one if there are at most three steps up and the door doesn’t swing out over them.`,
        'OBC 2024, 9.8.6.2',
        OBC9,
      );
    const cuts = change!.cuts.filter((o) => ids.includes(o.section));
    if (cuts.length)
      add(
        'code',
        'todo',
        'New holes in existing walls',
        `${cuts.length === 1 ? 'One new window or door goes' : `${cuts.length} new windows and doors go`} into walls that stand today. The wall above each hole needs a beam (a lintel) sized for its width and for the roof or floor it carries. Check for wires, pipes and ducts in the wall before cutting.`,
        'OBC 2024, 9.23.12',
        OBC9,
      );
  }

  /** New landings and steps. With only one set at the front, it's called what it is. */
  function stepsTitle(p: (typeof geo.porches)[number], front: string, other: string) {
    return p.faces === 'front' && newSteps.length === 1
      ? front
      : `${p.name}, ${WALLS[p.faces]}${newSteps.filter((q) => q.name === p.name && q.faces === p.faces).length > 1 ? ` ${newSteps.indexOf(p) + 1}` : ''}: ${other}`;
  }
  function stepRules() {
    for (const p of newSteps) {
      const rise = p.risers ? p.height / p.risers : 0,
        deep = Math.min(p.stepWidth, 1.1),
        landing = p.depth >= deep - EPS && p.width >= p.stepWidth - EPS;
      add(
        'code',
        landing ? 'pass' : 'fail',
        stepsTitle(p, 'Landing outside the front door', 'landing'),
        landing
          ? 'Big enough for these steps.'
          : 'The landing has to be at least as wide as the steps, and deep enough to stand on while opening the door.',
        'OBC 2024, 9.8.6.3',
        OBC9,
        { actual: `${L(p.width)} wide, ${L(p.depth)} deep`, need: `at least ${L(p.stepWidth)} wide, ${L(deep)} deep` },
      );
      if (p.risers > 1) {
        const ok = rise <= 0.2 + 1e-6 && rise >= 0.125 - 1e-6 && p.stepRun >= 0.255 - 1e-6 && p.stepRun <= 0.355 + 1e-6;
        add(
          'code',
          ok ? 'pass' : 'fail',
          stepsTitle(p, 'Front step size', 'step size'),
          `${p.risers} equal steps up. Each can be 12.5 to 20 cm high and 25.5 to 35.5 cm deep.`,
          'OBC 2024, 9.8.4.1',
          OBC9,
          { actual: `${L(rise)} high, ${L(p.stepRun)} deep`, need: `at most ${L(0.2)} high, at least 0.255 m deep` },
        );
      }
      if (p.height > 0.6) {
        const ok = p.rails && p.railHeight >= 0.9 - EPS;
        add(
          'code',
          ok ? 'pass' : 'fail',
          stepsTitle(p, 'Railing around the landing', 'railing'),
          `The landing is more than ${B(0.6)} above the ground, so its open sides need a guard.`,
          'OBC 2024, 9.8.8',
          OBC9,
          { actual: p.rails ? B(p.railHeight) : 'no railing', need: `at least ${B(0.9)}` },
        );
      }
      if (p.risers > 3)
        add(
          'code',
          p.stepRail !== 'none' && p.rails ? 'pass' : 'fail',
          stepsTitle(p, 'Handrail on the front steps', 'handrail'),
          'More than three steps up need a handrail on at least one side.',
          'OBC 2024, 9.8.7.1',
          OBC9,
        );
    }
  }

  /** Building Code checks for a changed part of the house: its walls, foundation and roof. */
  function partRules(changed: Change) {
    const { house } = plan,
      H = house.floorHeight,
      fresh = newWalls.reduce((a, w) => a + w.fresh, 0);
    if (fresh > 0.05)
      add(
        'code',
        'todo',
        'Foundation under the new walls',
        `About ${L(fresh)} of new outside wall stands where there is no foundation today. In clay or unknown soil its footing goes at least ${B(1.2)} below the ground, and it has to be tied to the old foundation so the two don’t settle apart.`,
        'OBC 2024, 9.12.2.2',
        OBC9,
      );
    const tall = parts.find((s) => s.roof !== 'flat'),
      widest = Math.max(0, ...parts.map((s) => (s.ridge === 'front' ? s.width : s.depth)));
    if (tall)
      add(
        'code',
        'todo',
        'Roof and beams need a designer',
        `The changed roof spans ${L(widest)}. Have a qualified designer or an engineer size the roof framing, the snow load where roofs meet, the beams over doors and windows, and a beam for any inside wall you take out. The old outside walls may be holding up the roof.`,
        'OBC 2024, 9.4 and 9.23',
        OBC9,
      );
    const sky = today ? skylights(today.plan.house, house, changed) : { lost: 0, vents: 0, gap: Infinity };
    if (sky.lost || sky.vents || sky.gap < 0.3)
      add(
        'code',
        'warn',
        'Skylights and vents in the way',
        [
          sky.lost &&
            `The new roof covers ${sky.lost === 1 ? 'one skylight' : `${sky.lost} skylights`}, so ${sky.lost === 1 ? 'it comes' : 'they come'} out.`,
          sky.vents &&
            `${sky.vents === 1 ? 'One roof vent has' : `${sky.vents} roof vents have`} to be extended up through the new roof.`,
          sky.gap < 0.3 &&
            `The skylight that stays ends up only ${L(Math.max(0, sky.gap))} from where the two roofs meet, where rain and snow collect. Ask the roofer if it can be sealed properly there or has to move.`,
        ]
          .filter(Boolean)
          .join(' '),
        'Buildability',
        null,
      );

    const gross = changed.walls.reduce((a, w) => a + w.length * (w.height + H), 0),
      glass = house.openings
        .filter((o) => changed.sections.has(o.section) && changed.fresh.openings.includes(o))
        .reduce((a, o) => a + glassOf(o), 0),
      share = gross ? (glass / gross) * 100 : 0;
    add(
      'code',
      share > 22 ? 'fail' : share > 17 ? 'warn' : 'pass',
      'Amount of glass',
      share > 17
        ? 'More than 17% of the wall is glass, so the windows have to insulate better than usual. Over 22% needs an energy calculation for the whole house.'
        : 'Low enough for standard energy-efficient windows.',
      'OBC 2024, SB-12, 3.1.1.1.(7) to (9)',
      SB12,
      { actual: `${share.toFixed(1)}% of the walls`, need: 'at most 17%' },
    );
    if (changed.floorAdded > 0.05)
      add(
        'code',
        'todo',
        'Insulation in the new part',
        'For a house without electric heat: walls RSI 3.34 (R-19) plus RSI 0.88 (R-5) rigid foam, attic RSI 10.56 (R-60), floor over a cold space RSI 5.46 (R-31), and windows with a U-value of 1.6 or less.',
        'OBC 2024, SB-12, Table 3.1.1.11',
        SB12,
      );
  }
}
