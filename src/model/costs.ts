import type { Opening, Plan } from './types.ts';
import { FT, SQFT } from './units.ts';
import { type Geo, type Point3, gableRoof, roofShape } from './geometry.ts';
import { type Change, needsPermit } from './versions.ts';
import { OPENING_NAMES } from './catalog.ts';
import { roofSize } from './placement.ts';

export type Unit = 'each' | 'sheet' | 'bag' | 'set' | 'lin ft' | 'sq ft' | 'm³';
export interface Line {
  group: string;
  id: string;
  name: string;
  unit: Unit;
  qty: number;
  basis: string;
}
type Add = (group: string, id: string, name: string, unit: Unit, qty: number, basis: string) => void;

const lf = (m: number) => m / FT,
  sf = (m2: number) => m2 / SQFT;
const IN16 = 0.4064;

const round = (unit: Unit, qty: number) =>
  ['each', 'sheet', 'bag', 'set'].includes(unit) ? Math.ceil(qty - 1e-6) : Math.ceil(qty * 10 - 1e-6) / 10;

/** Quantities for this version, in the units Canadian lumber yards sell by. The same product used in two places is one line. */
export function takeoff(plan: Plan, geo: Geo, change: Change | null = null): Line[] {
  const out: Line[] = [],
    byId = new Map<string, Line>();
  for (const l of [
    ...(change?.any ? houseWork(plan, change) : []),
    ...(plan.sunroom.show ? roomWork(plan, geo) : []),
  ]) {
    const has = byId.get(l.id);
    if (!has) {
      byId.set(l.id, l);
      out.push(l);
    } else {
      has.qty += l.qty;
      has.basis = 'house and sunroom';
    }
  }
  return out.map((l) => ({ ...l, qty: round(l.unit, l.qty) }));
}

/** Area seen from above of a roof face, and the part of one that lies past a line. Points are [across, height, along]. */
const planArea = (pts: Point3[]) =>
  Math.abs(
    pts.reduce((a, [x, , z], i) => {
      const [p, , q] = pts[(i + 1) % pts.length];
      return a + x * q - p * z;
    }, 0),
  ) / 2;
const clip = (pts: Point3[], past: (along: number) => number): Point3[] =>
  pts.flatMap((p, i) => {
    const q = pts[(i + 1) % pts.length],
      [a, b] = [past(p[2]), past(q[2])],
      t = a / (a - b);
    return [
      ...(a >= 0 ? [p] : []),
      ...((a > 0 && b < 0) || (a < 0 && b > 0) ? [p.map((v, j) => v + (q[j] - v) * t) as Point3] : []),
    ];
  });

/** Changing the house itself: foundation, floor, walls, roof, doors and windows. */
function houseWork(plan: Plan, change: Change) {
  const { house } = plan,
    out: Line[] = [],
    add: Add = (group, id, name, unit, qty, basis) => {
      if (qty > 0.001) out.push({ group, id, name, unit, qty, basis });
    };
  const parts = house.sections.filter((s) => change.sections.has(s.id) && !s.detached),
    floor = change.floorAdded,
    H = house.floorHeight,
    sum = <T>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + f(x), 0);
  const walls = change.walls.filter((w) => !w.kept),
    run = sum(walls, (w) => w.length),
    fresh = sum(walls, (w) => w.fresh);
  const roofs = parts
    .filter((s) => s.roof !== 'flat')
    .map((s) => {
      const side = s.ridge === 'side',
        wall = side ? s.width : s.depth,
        deep = side ? s.depth : s.width;
      if (s.roof === 'hip') {
        const r = roofShape(house, s),
          w = r.rect.x1 - r.rect.x0,
          d = r.rect.z1 - r.rect.z0;
        return {
          over: 0,
          eaves: 2 * (w + d),
          area: w * d * Math.hypot(1, r.k),
          valley: 0,
          sill: 0,
          rakes: 0,
          gable: 0,
          span: Math.min(w, d),
          wall,
        };
      }
      const r = gableRoof(house, s),
        half = (r.edges[1] - r.edges[0]) / 2,
        slope = Math.hypot(1, r.k),
        open = r.ends.filter((e) => e.open).length,
        joined = r.ends.flatMap((e) => (e.join && e.join.limit !== e.wall ? [{ ...e, join: e.join }] : []));
      const tips = (e: (typeof joined)[number]) => ({
        in: e.join.hip?.half ?? 0,
        y: e.join.hip?.peak ?? r.peak,
        at: e.join.hip ? e.join.limit : e.ridge,
      }); // the top end of each valley
      // Rafters, ridge, valley and hip boards for the part of the new roof that lies on top of the old one.
      const over = sum(joined, (e) => {
        const past = (a: number) => (a - e.wall) * e.sgn,
          t = tips(e),
          h = e.join.host,
          wide = Math.min(half, (r.peak - (r.side ? h.at(e.wall, r.mid) : h.at(r.mid, e.wall))) / r.k);
        const plan = sum(r.faces, (f) => planArea(clip(f.pts, past)));
        return (
          (plan / 0.61) * slope +
          Math.max(0, past(e.ridge)) +
          2 * Math.hypot(wide - t.in, past(t.at)) +
          (e.join.hip ? 2 * Math.hypot(t.in, r.peak - t.y, t.at - e.ridge) : 0)
        );
      });
      return {
        over,
        eaves: 2 * Math.abs(r.ends[1].eave - r.ends[0].eave),
        area: sum(r.faces, (f) => planArea(f.pts) * Math.hypot(1, f.k)),
        valley: sum(joined, (e) => {
          const t = tips(e);
          return 2 * Math.hypot(half - t.in, t.y - r.eave, t.at - e.eave);
        }),
        sill: sum(joined, (e) => 2 * tips(e).in), // along the old ridge
        rakes: open * 2 * half * slope,
        gable: (open * deep * (r.peak - r.soffit)) / 2,
        span: 2 * half,
        wall,
      };
    });
  // Holes in the new walls save wall. Holes cut into standing walls need framing around them, and old ones have to be closed up.
  const { fresh: added, gone, cuts, patch } = change,
    size = (o: Opening) => o.width * o.height,
    holes = sum(
      added.openings.filter((o) => !cuts.includes(o) && o.type !== 'garage'),
      size,
    );
  const area = Math.max(0, sum(walls, (w) => w.length * w.height) + sum(roofs, (r) => r.gable) - holes) + patch,
    flat = Math.max(0, sum(walls, (w) => w.length * w.height) - holes) + patch,
    cm = (m: number) => Math.round(m * 100);
  const edging = sum(cuts, (o) => 4 * (o.sill + o.height) + 2 * o.width),
    wallNote = parts.length ? 'new and rebuilt walls' : 'old holes closed up';

  let g = 'Tear-out and foundation';
  if (gone.openings.length || gone.porches.length || cuts.length)
    add(
      g,
      'bin',
      'Disposal bin',
      'each',
      1,
      [
        walls.length && 'old walls and roof edge',
        gone.openings.length && 'old windows and doors',
        cuts.length && 'cut-out wall',
        gone.porches.length && 'old porch or steps',
      ]
        .filter(Boolean)
        .join(', '),
    );
  add(
    g,
    'concrete',
    'Ready-mix concrete, footing and wall',
    'm³',
    fresh * (0.5 * 0.2 + 0.2 * (1 + H - 0.24)) * 1.05,
    `${fresh.toFixed(2)} m of new foundation, 1.2 m deep, 5% extra`,
  );
  add(g, 'form', 'Wall forms, both faces', 'sq ft', sf(fresh * (1 + H - 0.24) * 2), 'rental');
  add(g, 'dampproof', 'Foundation damp-proofing', 'sq ft', sf(fresh * 1.2), 'below the ground');
  add(g, 'drain', 'Drain pipe and gravel', 'lin ft', lf(fresh), 'along the new footing');
  if (fresh > 0.05) add(g, 'dowel', 'Steel dowels into the old foundation', 'each', 6, 'three at each end');
  g = 'Floor';
  add(
    g,
    'joist',
    '2×10 joists and rim',
    'lin ft',
    ((sf(floor) * 12) / 16 + lf(fresh)) * 1.1,
    'joists at 16″, 10% extra',
  );
  add(g, 'subfloor', '3/4″ T&G subfloor, 4×8', 'sheet', (sf(floor) * 1.1) / 32, '10% extra');
  add(g, 'floor-insulation', 'Floor insulation', 'sq ft', sf(floor), 'if the space below isn’t heated');
  add(g, 'floor-finish', 'Flooring', 'sq ft', sf(floor) * 1.1, 'new floor only, 10% extra');
  g = 'Walls';
  add(
    g,
    'stud',
    '2×6 wall framing',
    'lin ft',
    lf(area / IN16 + run * 3 + edging) * 1.15,
    'studs at 16″ plus plates, 15% extra',
  );
  add(
    g,
    'header',
    '2×10 for beams over openings',
    'lin ft',
    lf(sum(added.openings, (o) => (o.width + 0.3) * 3)) * 1.05,
    '3-ply, sizes to be confirmed by the designer',
  );
  add(g, 'sheathing', '7/16″ OSB sheathing, 4×8', 'sheet', (sf(area) * 1.1) / 32, '10% extra');
  add(g, 'foam', 'Rigid foam, R-5', 'sq ft', sf(area) * 1.1, 'over the sheathing, 10% extra');
  add(
    g,
    'siding',
    'Siding and house wrap',
    'sq ft',
    sf(area) * 1.1,
    `${wallNote}${parts.length ? ' with the triangle' : ''}, 10% extra`,
  );
  add(g, 'wall-insulation', 'Wall insulation', 'sq ft', sf(flat), parts.length ? 'walls below the ceiling' : wallNote);
  add(
    g,
    'drywall',
    'Drywall, 4×8',
    'sheet',
    (sf(flat + floor) * 1.1) / 32,
    `${floor > 0.05 ? 'new walls and ceiling' : wallNote}, 10% extra`,
  );
  add(
    g,
    'flash-tape',
    'Flashing tape around openings',
    'lin ft',
    lf(sum(cuts, (o) => 2 * (o.width + o.height))) * 1.1,
    'holes cut into standing walls, 10% extra',
  );
  g = 'Door and windows';
  // One line for each size, so a price stays with the window it was entered for.
  for (const type of ['entry', 'window', 'door', 'patio', 'garage'] as const)
    for (const [w, list] of Map.groupBy(
      added.openings.filter((o) => o.type === type),
      (o) => `${cm(o.width)}x${cm(o.height)}`,
    )) {
      add(
        g,
        `${type}-${w}`,
        `${{ ...OPENING_NAMES, entry: 'Front door unit with side and top glass', door: 'Outside door' }[type]}, ${w.replace('x', ' × ')} cm`,
        'each',
        list.length,
        'from the design',
      );
    }
  add(
    g,
    'trim',
    'Trim, inside and outside',
    'lin ft',
    lf(sum(added.openings, (o) => 4 * o.height + 3 * o.width)) * 1.1,
    '10% extra',
  );
  g = 'Roof';
  for (const [w, list] of Map.groupBy(
    added.details.filter((d) => d.type === 'skylight'),
    (d) => {
      const s = roofSize(house, d);
      return `${cm(s.across)}x${cm(s.up)}`;
    },
  ))
    add(
      g,
      `skylight-${w}`,
      `Skylight with flashing kit, ${w.replace('x', ' × ')} cm`,
      'each',
      list.length,
      'from the design',
    );
  add(g, 'roof-vent', 'Roof vent', 'each', added.details.filter((d) => d.type === 'vent').length, 'from the design');
  add(
    g,
    'truss',
    'Roof trusses or rafter pairs',
    'each',
    sum(roofs, (r) => Math.ceil(r.wall / 0.61) + 1),
    roofs.length ? `${Math.max(...roofs.map((r) => r.span)).toFixed(1)} m span at 24″` : '',
  );
  add(
    g,
    'overbuild',
    '2×6 framing over the main roof',
    'lin ft',
    lf(sum(roofs, (r) => r.over)) * 1.15,
    'where the new roof runs back over the old one, 15% extra',
  );
  const top = sf(sum(roofs, (r) => r.area));
  add(g, 'roof-sheathing', '1/2″ roof sheathing, 4×8', 'sheet', (top * 1.1) / 32, '10% extra');
  add(g, 'shingle', 'Shingles and underlay', 'sq ft', top * 1.1, '10% extra');
  add(
    g,
    'ice-shield',
    'Ice and water shield, 3 ft wide',
    'lin ft',
    lf(sum(roofs, (r) => r.eaves + r.valley)) * 1.05,
    'eaves and valleys',
  );
  add(
    g,
    'flashing',
    'Metal flashing',
    'lin ft',
    lf(sum(roofs, (r) => r.valley + r.sill)) * 1.1,
    'where the roofs meet, 10% extra',
  );
  add(
    g,
    'fascia',
    'Fascia and soffit',
    'lin ft',
    lf(sum(roofs, (r) => r.eaves + r.rakes)) * 1.1,
    'roof edges, 10% extra',
  );
  add(g, 'gutter', 'Eavestrough', 'lin ft', lf(sum(roofs, (r) => r.eaves)), 'low roof edges');
  add(
    g,
    'downspout',
    'Downspout',
    'each',
    change.drawn.details.filter((d) => d.type === 'downspout').length,
    'from the design',
  );
  add(g, 'attic-insulation', 'Attic insulation, R-60', 'sq ft', sf(floor), 'above the new floor area');
  g = 'Finishing';
  add(
    g,
    'wall-vent',
    'Wall vent cover',
    'each',
    added.details.filter((d) => d.type === 'wallVent').length,
    'from the design',
  );
  add(g, 'lamp', 'Outside light', 'each', added.details.filter((d) => d.type === 'lamp').length, 'from the design');
  for (const [i, p] of added.porches.entries()) {
    const rise = Math.max(0, Math.round(p.height / 0.175) - 1);
    add(
      g,
      i ? `porch-${i + 1}` : 'porch',
      `${p.name}, ${p.material}`,
      'set',
      1,
      `${cm(p.width)} × ${cm(p.depth)} cm landing`,
    );
    if (p.rails)
      add(
        g,
        i ? `railing-${i + 1}` : 'railing',
        'Guard and railing',
        'lin ft',
        lf(
          2 * p.depth +
            Math.max(0, p.width - p.stepWidth) +
            { both: 2, none: 0, left: 1, right: 1 }[p.stepRail] * rise * p.stepRun,
        ),
        'landing and steps',
      );
  }
  add(g, 'paint', 'Primer and paint', 'sq ft', sf(flat + floor), 'one coat of each');
  add(g, 'electrical', 'Outlets, lights and wiring', 'set', floor > 0.05 ? 1 : 0, 'allowance');
  if (floor > 0.05) add(g, 'heat-extend', 'Heating for the new area', 'set', 1, 'allowance');
  return out;
}

function roomWork(plan: Plan, geo: Geo) {
  const sr = plan.sunroom,
    w = sr.width,
    p = sr.projection,
    h = sr.wallHeight;
  const out: Line[] = [],
    add: Add = (group, id, name, unit, qty, basis) => {
      if (qty > 0.001) out.push({ group, id, name, unit, qty, basis });
    };
  const raised = ['piers', 'helical'].includes(sr.foundation);
  const rows = p > 3.7 ? 2 : 1;
  const piers = (Math.ceil(w / 1.83 - 1e-6) + 1) * rows;
  const solid = Object.values(geo.walls).reduce((a, x) => a + x.solid, 0);
  const walls = Object.values(geo.walls);
  const perimeter = w + 2 * p;

  let g = 'Foundation';
  if (sr.foundation === 'piers') {
    const len = sr.foundationDepth + Math.max(0.1, sr.floorHeight - 0.5);
    add(g, 'tube', '12″ concrete form tube', 'lin ft', lf(piers * len), `${piers} piers`);
    add(
      g,
      'concrete-bag',
      'Concrete mix, 30 kg bag',
      'bag',
      ((piers * len * Math.PI * 0.1524 ** 2) / 0.0142) * 1.05,
      `${piers} piers, 5% extra`,
    );
    add(g, 'post-base', 'Post base bracket', 'each', piers, 'one per pier');
  }
  if (sr.foundation === 'helical')
    add(g, 'helical', 'Helical pile, installed', 'each', piers, `one every 6 ft, ${rows} row${rows > 1 ? 's' : ''}`);
  if (sr.foundation === 'frostwall') {
    add(
      g,
      'concrete',
      'Ready-mix concrete, footing and wall',
      'm³',
      perimeter * (0.5 * 0.2 + 0.2 * Math.max(0.2, sr.foundationDepth - 0.2 + sr.floorHeight)) * 1.05,
      '8″ wall on 20″ footing, 5% extra',
    );
    add(
      g,
      'form',
      'Wall forms, both faces',
      'sq ft',
      sf(perimeter * (sr.foundationDepth + sr.floorHeight) * 2),
      'rental',
    );
  }
  if (!raised) {
    add(
      g,
      'slab-concrete',
      'Ready-mix concrete, 4″ floor slab',
      'm³',
      geo.floorArea * 0.1 * 1.05,
      'floor area, 5% extra',
    );
    add(g, 'gravel', 'Compacted gravel base, 6″', 'm³', geo.floorArea * 0.15 * 1.1, 'floor area, 10% extra');
    add(g, 'mesh', 'Reinforcing mesh', 'sq ft', sf(geo.floorArea * 1.1), 'floor area, 10% overlap');
  }
  g = 'Floor';
  if (raised) {
    const joists = Math.ceil(w / IN16 - 1e-6) + 1;
    add(
      g,
      'joist',
      '2×10 joists and rim',
      'lin ft',
      lf(joists * p + 2 * w) * 1.05,
      `${joists} joists at 16″, 5% extra`,
    );
    add(
      g,
      'beam',
      '2×10 for 3-ply beam',
      'lin ft',
      lf(3 * w * rows) * 1.05,
      `${rows} beam${rows > 1 ? 's' : ''}, 5% extra`,
    );
    add(g, 'hanger', 'Joist hanger', 'each', joists, 'at the house ledger');
    add(g, 'subfloor', '3/4″ T&G subfloor, 4×8', 'sheet', (sf(geo.floorArea) * 1.1) / 32, '10% extra');
    if (sr.heated) add(g, 'floor-insulation', 'Floor insulation', 'sq ft', sf(geo.floorArea), 'floor area');
  }
  const floors = {
    vinylPlank: 'Vinyl plank flooring',
    tile: 'Porcelain tile',
    wood: 'Wood flooring',
    concrete: 'Concrete sealer',
  };
  add(
    g,
    `floor-${sr.floorMaterial}`,
    floors[sr.floorMaterial] ?? 'Flooring',
    'sq ft',
    sf(geo.floorArea) * 1.1,
    '10% extra',
  );

  g = 'Walls and glass';
  const frames = { vinyl: 'Vinyl', aluminum: 'Aluminum', wood: 'Wood' };
  const posts = walls.reduce((a, x) => a + Math.max(1, Math.round((x.length - x.doorWidth) / 1)) + 1, 0);
  add(
    g,
    `frame-${sr.frameMaterial}`,
    `${frames[sr.frameMaterial] ?? 'Frame'} posts and header`,
    'lin ft',
    lf(posts * h + perimeter * 2) * 1.05,
    `${posts} posts, header and sill, 5% extra`,
  );
  const wallGlass = walls.reduce((a, x) => a + x.glass - x.doorWidth * geo.doorHeight, 0);
  add(
    g,
    sr.heated ? 'glass-double' : 'glass-single',
    sr.heated ? 'Double-glazed low-E windows' : 'Sunroom windows',
    'sq ft',
    sf(wallGlass),
    'measured glass area',
  );
  add(g, 'door', 'Sliding patio door', 'each', 1, 'from the design');
  if (solid > 0.01) {
    const plates = perimeter - geo.walls[sr.door.wall].doorWidth;
    add(
      g,
      'stud',
      '2×6 wall framing',
      'lin ft',
      lf(solid / IN16 + plates * 3) * 1.1,
      'studs at 16″ plus plates, 10% extra',
    );
    add(g, 'sheathing', '7/16″ OSB sheathing, 4×8', 'sheet', (sf(solid) * 1.1) / 32, '10% extra');
    add(g, 'siding', 'Siding and house wrap', 'sq ft', sf(solid) * 1.1, '10% extra');
    add(g, 'wall-insulation', 'Wall insulation', 'sq ft', sf(solid), 'solid wall area');
    add(g, 'wall-finish', 'Interior wall finish', 'sq ft', sf(solid) * 1.1, '10% extra');
  }
  g = 'Roof';
  const roofSf = sf(geo.roofSurface);
  const roofs = {
    panel: 'Insulated roof panel',
    glass: 'Glass roof panel, tempered/laminated',
    polycarbonate: 'Multiwall polycarbonate roof',
  };
  if (sr.roofMaterial === 'shingle') {
    const span = sr.roof === 'gable' ? (w / 2 + sr.overhang) * geo.slopeFactor : (p + sr.overhang) * geo.slopeFactor;
    const run = sr.roof === 'gable' ? p + sr.overhang : w + 2 * sr.overhang;
    const n = (Math.ceil(run / IN16) + 1) * (sr.roof === 'gable' ? 2 : 1);
    add(g, 'rafter', '2×8 rafters', 'lin ft', lf(n * span) * 1.05, `${n} rafters at 16″, 5% extra`);
    add(g, 'roof-sheathing', '1/2″ roof sheathing, 4×8', 'sheet', (roofSf * 1.1) / 32, '10% extra');
    add(g, 'shingle', 'Shingles and underlay', 'sq ft', roofSf * 1.1, '10% extra');
    add(g, 'roof-insulation', 'Roof insulation', 'sq ft', sf(geo.floorArea * geo.slopeFactor), 'ceiling area');
    add(g, 'ceiling', 'Ceiling finish', 'sq ft', sf(geo.floorArea * geo.slopeFactor) * 1.1, '10% extra');
  } else add(g, `roof-${sr.roofMaterial}`, roofs[sr.roofMaterial], 'sq ft', roofSf, 'roof area with overhang');
  add(
    g,
    'flashing',
    'Flashing at the house',
    'lin ft',
    lf(sr.roof === 'gable' ? w * geo.slopeFactor : w) * 1.1,
    '10% extra',
  );
  const gutter = sr.roof === 'gable' ? 2 * (p + sr.overhang) : w + 2 * sr.overhang;
  add(g, 'gutter', 'Eavestrough', 'lin ft', lf(gutter), 'low roof edge');
  add(g, 'downspout', 'Downspout', 'each', sr.roof === 'gable' ? 2 : 1, 'one per run');

  g = 'Finishing';
  if (geo.steps.risers)
    add(
      g,
      'steps',
      'Outside steps and landing',
      'set',
      1,
      `${geo.steps.risers} riser${geo.steps.risers > 1 ? 's' : ''}`,
    );
  if (sr.guards && geo.steps.risers > 1)
    add(g, 'railing', 'Guard and railing', 'lin ft', lf(2 * geo.steps.out), 'both sides of the steps');
  add(g, 'electrical', 'Outlets, lights and wiring', 'set', 1, 'allowance');
  if (sr.heated) add(g, 'heat', 'Heating and cooling unit', 'each', 1, 'heated room');
  return out;
}

/** St. Thomas By-law 150-2016, Schedule B: additions are $1.00 per sq ft with a $500 minimum. Alterations, such as a new window, cost at least $200. */
export const permitFee = ({ floorArea }: { floorArea: number }) => Math.max(500, sf(floorArea));
export const ALTERATION_FEE = 200;

export type Estimate = ReturnType<typeof estimate>;
export function estimate(plan: Plan, geo: Geo, change: Change | null = null) {
  const c = plan.costs;
  const lines = takeoff(plan, geo, change).map((l) => {
    const saved = c.items[l.id] ?? {};
    const qty = saved.qty ?? l.qty;
    return {
      ...l,
      autoQty: l.qty,
      qty,
      price: saved.price ?? null,
      product: saved.product ?? '',
      total: saved.price == null ? null : qty * saved.price,
    };
  });
  const custom = c.custom.map((x) => ({ ...x, total: x.qty * x.price }));
  const materials = [...lines, ...custom].reduce((a, l) => a + (l.total ?? 0), 0);
  const contingency = ((materials + c.labour) * c.contingency) / 100;
  const hst = ((materials + c.labour + contingency) * c.hst) / 100;
  const addition = plan.sunroom.show || (change?.sections.size ?? 0) > 0;
  const permit = addition
    ? permitFee({ floorArea: (plan.sunroom.show ? geo.floorArea : 0) + (change?.floorAdded ?? 0) })
    : change && needsPermit(change)
      ? ALTERATION_FEE
      : 0;
  const priced = lines.filter((l) => l.price != null).length;
  return {
    lines,
    custom,
    materials,
    labour: c.labour,
    contingency,
    hst,
    permit,
    total: materials + c.labour + contingency + hst + permit,
    priced,
    count: lines.length,
    started: priced > 0 || custom.length > 0 || c.labour > 0,
  };
}
