import test from 'node:test';
import assert from 'node:assert/strict';
import type { House, Item, ItemList, Opening, Plan, Wall } from '../src/model/types.ts';
import type { Rule } from '../src/model/rules.ts';
import { parseLength, formatLength } from '../src/model/units.ts';
import sample from './sample-plan.json' with { type: 'json' };
import file from '../house-plan.json' with { type: 'json' };
import { defaultDoc, loadDoc, normalizeDoc, normalizePlan } from '../src/model/plan.ts';
import { CURRENT, commit, compareHouses, nextName, openVersion, skylights } from '../src/model/versions.ts';
import { readFront, writeFront } from '../src/model/front.ts';
import {
  placeAt,
  problem,
  resizeOnRoof,
  roofSize,
  gaps,
  carrySteps,
  flatWall,
  spotOf,
  wallTop,
  hasSteps,
} from '../src/model/placement.ts';
import { TOOLS } from '../src/model/catalog.ts';
import {
  derive,
  entryParts,
  gableRoof,
  openWalls,
  roofJoin,
  roofShape,
  roofTop,
  unionArea,
} from '../src/model/geometry.ts';
import { checkRules, glazingPercent, limits } from '../src/model/rules.ts';
import { takeoff, estimate, permitFee } from '../src/model/costs.ts';

// Most tests use a made-up two-storey house, saved in the first version's file format, so they also check that old files still open.
const defaultPlan = () => normalizePlan(structuredClone(sample));
const housePlan = () => openVersion(defaultDoc(), CURRENT),
  sunroomPlan = () => openVersion(defaultDoc(), 'sunroom');
const near = (a: number | null | undefined, b: number | null, e = 1e-3) =>
  assert.ok(typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) < e, `${a} should be about ${b}`);
const run = (edit?: (p: Plan) => void) => {
  const p = defaultPlan();
  edit?.(p);
  const g = derive(p);
  return { p, g, rules: checkRules(p, g) };
};
const find = (r: { rules: Rule[] }, title: string) => r.rules.find((x) => x.title === title)!;

test('reads tape-measure lengths', () => {
  near(parseLength(`12' 6"`), 3.81);
  near(parseLength('12 ft 6 1/2 in'), 3.8227);
  near(parseLength('12.5'), 3.81);
  near(parseLength("12'"), 3.6576);
  near(parseLength('90"'), 2.286);
  near(parseLength('3.8m'), 3.8);
  near(parseLength('380 cm'), 3.8);
  near(parseLength('3.8', 'metric'), 3.8);
  near(parseLength(`12'6`), 3.81);
  near(parseLength(`-2'`), -0.6096);
  near(parseLength('365', 'metric'), 3.65);
  near(parseLength('36.5', 'metric'), 36.5);
  assert.equal(parseLength('abc'), null);
  assert.equal(parseLength(''), null);
});
test('every displayed length can be typed back in', () => {
  for (let half = -40; half < 900; half++) {
    const m = half * 0.0127;
    near(parseLength(formatLength(m)), m, 1e-6);
    near(parseLength(formatLength(m, 'metric'), 'metric'), m, 0.0051);
  }
});
test('overlapping rectangles are counted once', () => {
  near(
    unionArea([
      { x0: 0, x1: 2, z0: 0, z1: 2 },
      { x0: 1, x1: 3, z0: 0, z1: 2 },
    ]),
    6,
  );
});
test('places the room correctly on every wall', () => {
  const at = (wall: Wall) =>
    run((p) => {
      Object.assign(p.sunroom, { wall, offset: 1, width: 3, projection: 2 });
    });
  const m = defaultPlan().house.sections[0];
  let r = at('back').g.rect;
  near(r.x1, m.x + m.width - 1);
  near(r.z0, m.z + m.depth);
  near(r.z1, m.z + m.depth + 2);
  r = at('front').g.rect;
  near(r.x0, m.x + 1);
  near(r.z1, m.z);
  r = at('left').g.rect;
  near(r.x1, m.x);
  near(r.z1, m.z + m.depth - 1);
  r = at('right').g.rect;
  near(r.x0, m.x + m.width);
  near(r.z0, m.z + 1);
  assert.deepEqual(
    Object.values(at('back').g.walls).map((w) => w.faces),
    ['back', 'right', 'left'],
  );
});
test('sample plan has no rule failures', () => {
  assert.deepEqual(
    run()
      .rules.filter((x) => x.status === 'fail')
      .map((x) => x.title),
    [],
  );
});
test('rear yard: exact limit passes, slightly deeper fails', () => {
  const { p, g } = run();
  const max = limits(p, g).projection;
  assert.equal(
    find(
      run((q) => {
        q.sunroom.projection = max;
      }),
      'Rear yard',
    ).status,
    'pass',
  );
  const over = run((q) => {
    q.property.lotDepth = 28;
  });
  assert.equal(find(over, 'Rear yard').status, 'fail');
});
test('an already deficient yard may be matched but not reduced', () => {
  const edit = (offset: number) => (p: Plan) => {
    p.house.sections[0].x = 0.8;
    Object.assign(p.sunroom, {
      offset,
      width: 7.9248 - offset,
      walls: { outer: 'glass', left: 'glass', right: 'solid' },
    });
  };
  assert.equal(find(run(edit(0)), 'Left side yard').status, 'pass');
  assert.equal(
    find(
      run((p) => {
        edit(0)(p);
        p.sunroom.width += 0.2;
      }),
      'Left side yard',
    ).status,
    'fail',
  );
});
test('coverage limit', () => {
  const r = run((p) => {
    p.property.otherBuildings = 150;
  });
  assert.equal(find(r, 'Lot coverage').status, 'fail');
});
test('glass near a lot line', () => {
  assert.equal(glazingPercent(30, 1.19), 0);
  assert.equal(glazingPercent(10, 1.2), 8);
  assert.equal(glazingPercent(40, 4), 32);
  assert.equal(glazingPercent(150, 6), 19);
  near(glazingPercent(45, 4), 30);
  const close = (kind: 'glass' | 'solid') =>
    run((p) => {
      p.property.lotWidth = 15.24;
      p.house.sections[0].x = 1;
      Object.assign(p.sunroom, { offset: 3, width: 4.9248, walls: { outer: 'glass', left: 'glass', right: kind } });
    });
  assert.equal(find(close('glass'), 'Glass facing the left lot line').status, 'fail');
  assert.equal(find(close('solid'), 'Glass facing the left lot line').status, 'pass');
  assert.equal(find(close('solid'), 'Left side yard').status, 'pass');
});
test('foundation, ceiling, guards, bedroom window and snow', () => {
  assert.equal(
    find(
      run((p) => {
        p.sunroom.foundationDepth = 0.9;
      }),
      'Foundation depth',
    ).status,
    'fail',
  );
  assert.equal(
    find(
      run((p) => {
        p.sunroom.foundation = 'slab';
      }),
      'Foundation depth',
    ).status,
    'fail',
  );
  assert.equal(
    find(
      run((p) => {
        p.sunroom.wallHeight = 2;
      }),
      'Ceiling height',
    ).status,
    'fail',
  );
  assert.equal(
    find(
      run((p) => {
        p.sunroom.floorHeight = 0.9;
        p.sunroom.guards = false;
      }),
      'Guards at the steps',
    ).status,
    'fail',
  );
  assert.equal(
    find(
      run((p) => {
        p.house.openings.find((o) => o.type === 'patio')!.bedroom = true;
      }),
      'Bedroom window covered',
    ).status,
    'fail',
  );
  assert.equal(find(run(), 'Snow load on the roof').status, 'todo');
  assert.equal(
    find(
      run((p) => {
        p.sunroom.roofRating = 0.8;
      }),
      'Snow load on the roof',
    ).status,
    'fail',
  );
  assert.equal(
    find(
      run((p) => {
        p.sunroom.roofRating = 2;
      }),
      'Snow load on the roof',
    ).status,
    'pass',
  );
});
test('cost adds up', () => {
  const { p, g } = run();
  const items = takeoff(p, g);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.ok(items.every((i) => Number.isFinite(i.qty) && i.qty > 0));
  assert.equal(estimate(p, g).priced, 0);
  p.costs = {
    items: { door: { price: 1000 }, gutter: { price: 10, qty: 20 } },
    custom: [{ name: 'x', qty: 2, unit: 'each', price: 50 }],
    labour: 700,
    contingency: 10,
    hst: 13,
  };
  const e = estimate(p, g);
  near(e.materials, 1300);
  near(e.contingency, 200);
  near(e.hst, 286);
  near(e.permit, 500);
  near(e.total, 2986);
  near(permitFee({ floorArea: 700 * 0.09290304 }), 700);
});
test('glass and solid areas make up each wall', () => {
  for (const roof of ['shed', 'gable', 'flat'] as const)
    for (const wall of ['glass', 'window', 'solid'] as const) {
      const { p, g } = run((q) => {
        q.sunroom.roof = roof;
        q.sunroom.walls = { outer: wall, left: wall, right: wall };
      });
      for (const w of Object.values(g.walls)) near(w.glass + w.solid + w.length * p.sunroom.floorHeight, w.area);
    }
});
test('broken files are repaired', () => {
  assert.ok(derive(normalizePlan(null)).floorArea > 0);
  const p = normalizePlan({
    sunroom: { width: 'wide', wall: 'moon' },
    house: { sections: [{ width: 5 }], openings: [{ section: 'gone' }, null] },
  });
  assert.equal(p.sunroom.wall, 'back');
  assert.equal(p.house.openings.length, 0);
  assert.ok(derive(p).floorArea > 0);
});

test('old plan files keep their roof shape and gain no porches', () => {
  const { house } = defaultPlan(),
    [m] = house.sections;
  near(m.overhangLeft, 0.4);
  near(roofShape(house, m).k, 6 / 12);
  assert.deepEqual([house.porches, house.details], [[], []]);
});
test('the real house matches the tape measurements', () => {
  const { house } = housePlan(),
    sizes = openWalls({ ...house, sections: house.sections.filter((s) => !s.detached) });
  const by = (wall: Wall) =>
    sizes
      .filter((w) => w.wall === wall)
      .map((w) => +w.length.toFixed(3))
      .sort();
  assert.deepEqual(by('front'), [3.65, 4.35]);
  assert.deepEqual(by('back'), [8]);
  assert.deepEqual(by('left'), [3.05, 7.5]);
  assert.deepEqual(by('right'), [3.05, 7.5]);
  const front = roofShape(
    house,
    house.sections.find((s) => s.id === 'front')!,
  );
  near(front.soffit, 3);
  near(front.peak, 4.35);
});
test('the front roof meets the main roof in valleys that lie on both roofs', () => {
  const { house } = housePlan(),
    [main, front] = house.sections,
    a = roofShape(house, main),
    b = roofShape(house, front),
    join = roofJoin(house, front, 'back')!;
  near(a.at(b.mid, join.ridge), b.peak);
  near(join.eave, a.rect.z0, 0.01);
  near(a.at(b.rect.x0, join.eave), b.at(b.rect.x0, join.eave), 0.01);
  assert.equal(roofJoin(house, front, 'front'), null);
  assert.equal(roofJoin(house, main, 'left'), null);
});
test('the sunroom idea breaks no rules and says the lot is an estimate', () => {
  const p = sunroomPlan(),
    g = derive(p),
    rules = checkRules(p, g);
  assert.deepEqual(
    rules.filter((x) => x.status === 'fail').map((x) => x.title),
    [],
  );
  assert.ok(rules.some((x) => x.title === 'Measure the lot'));
  // The detached garage counts toward coverage but doesn't set the house's rear yard.
  near(g.before.back, p.property.lotDepth - 7.3 - 10.55);
  near(g.coverageBefore * g.lotArea, 8 * 7.5 + 4.35 * 3.05 + 5.8 * 6.1);
});
test('porch: open sides, steps, and a sunroom in its place', () => {
  const p = sunroomPlan(),
    [front, side] = derive(p).porches;
  assert.deepEqual([front.openLeft, front.openRight, front.risers], [true, false, 4]);
  assert.deepEqual([side.openLeft, side.openRight], [true, true]);
  Object.assign(p.sunroom, { wall: 'front', offset: 0, width: 3.6, projection: 2 });
  const g = derive(p);
  assert.deepEqual(
    g.blockedPorches.map((x) => x.name),
    ['Front porch'],
  );
  assert.ok(checkRules(p, g).some((x) => x.title === 'Porch or steps in the way'));
});

// ---- Versions and the new front ----
const open = (id?: string, doc = defaultDoc()) => {
  const now = openVersion(doc, CURRENT),
    p = openVersion(doc, id),
    g = derive(p),
    c = compareHouses(now.house, p.house),
    today = { plan: now, geo: derive(now) };
  return { now, p, g, c, today, rules: checkRules(p, g, today, c), doc };
};

test('the new front is one 8 m wall with a centred 1.75 m door unit and a window on each side', () => {
  const { p } = open('front-1'),
    h = { ...p.house, sections: p.house.sections.filter((s) => !s.detached) };
  assert.deepEqual(
    openWalls(h)
      .filter((w) => w.wall === 'front')
      .map((w) => +w.length.toFixed(3)),
    [8],
  );
  const [left, door, right] = p.house.openings.filter((o) => o.section === 'front');
  near(door.width, 1.75);
  near(door.offset + door.width / 2, 4);
  near(left.offset, 8 - right.offset - right.width);
  const parts = entryParts(door);
  near(2 * parts.side + door.leaf + 2 * 0.045 + 2 * 0.05, 1.75);
  near(parts.top + door.leafHeight + 0.02 + 0.05 + 0.045, door.height);
  assert.equal(p.sunroom.show, false);
});
test('its roof is a centred triangle as high as the highest point of the current roof', () => {
  const { now, p } = open('front-1'),
    front = roofShape(p.house, p.house.sections[1]),
    main = p.house.sections[0];
  near(front.peak, Math.max(...now.house.sections.map((s) => s.peak)));
  near(front.mid, main.x + 4);
  near(front.soffit, 3);
  const join = roofJoin(p.house, p.house.sections[1], 'back')!;
  near(join.ridge, roofShape(p.house, main).mid);
});
test('comparison finds what the new front changes, and nothing in the sunroom idea', () => {
  const { c, now, p } = open('front-1');
  assert.deepEqual([...c.sections], ['front']);
  near(c.floorAdded, 3.65 * 3.05);
  near(
    c.walls.reduce((a, w) => a + w.fresh, 0),
    3.65 + 3.05,
  );
  assert.deepEqual(
    c.walls.filter((w) => w.kept).map((w) => w.wall),
    ['right'],
  );
  assert.deepEqual(
    c.gone.porches.map((x) => x.name),
    ['Front porch'],
  );
  const sky = skylights(now.house, p.house, c);
  assert.equal(sky.lost, 1);
  assert.ok(sky.gap > 0.1 && sky.gap < 0.25);
  assert.equal(open('sunroom').c.any, false);
  assert.equal(open(CURRENT).c.any, false);
});
test('rules for the new front: nothing fails, no sunroom rules, and bad sizes are caught', () => {
  const { rules } = open('front-1'),
    status = (r: Rule[], title: string) => r.find((x) => x.title === title)?.status;
  assert.deepEqual(
    rules.filter((r) => r.status === 'fail').map((r) => r.title),
    [],
  );
  assert.ok(!rules.some((r) => /sunroom/i.test(r.title + r.detail)));
  assert.equal(new Set(rules.map((r) => r.title)).size, rules.length);
  const with_ = (edit: (p: Plan) => void) => {
    const doc = defaultDoc(),
      p = openVersion(doc);
    edit(p);
    return open(undefined, commit(doc, normalizePlan(p)).doc).rules;
  };
  assert.equal(
    status(
      with_((p) => writeFront(p, 'leaf', 0.7)),
      'Front door size',
    ),
    'fail',
  );
  assert.equal(
    status(
      with_((p) => writeFront(p, 'unitWidth', 2.6)),
      'Glass beside the door',
    ),
    'todo',
  );
  assert.equal(
    status(
      with_((p) => writeFront(p, 'unitHeight', 2.15)),
      'Glass above the door and the ceiling',
    ),
    undefined,
  );
  assert.equal(
    status(
      with_((p) => writeFront(p, 'landingDepth', 0.8)),
      'Landing outside the front door',
    ),
    'fail',
  );
  assert.equal(
    status(
      with_((p) => writeFront(p, 'stepRail', 'none')),
      'Handrail on the front steps',
    ),
    'fail',
  );
  assert.equal(
    status(
      with_((p) => writeFront(p, 'depth', 5)),
      'Front yard',
    ),
    'fail',
  );
  assert.equal(status(open(CURRENT).rules, 'Get a building permit before starting'), undefined);
});
test('materials for the new front', () => {
  const { p, g, c } = open('front-1'),
    items = takeoff(p, g, c),
    by = Object.fromEntries(items.map((l) => [l.id, l]));
  assert.equal(new Set(items.map((l) => l.id)).size, items.length);
  assert.ok(items.every((l) => Number.isFinite(l.qty) && l.qty > 0));
  assert.equal(by['entry-175x240'].qty, 1);
  assert.equal(by['window-110x156'].qty, 2);
  assert.ok(!items.some((l) => l.id.startsWith('door')));
  near(by['floor-insulation'].qty, 119.9, 0.11); // 3.65 x 3.05 m
  // Both roof slopes: from the front edge to where each one meets the main roof.
  const slope = Math.hypot(1, 1.67 / 4.2);
  near(by.shingle.qty, (13.6325 - 7.14 + (9.215 - 7.14)) * 4.2 * slope * 10.7639 * 1.1, 0.2);
  assert.equal(estimate(p, g, c).permit, 500);
  const now = open(CURRENT),
    e = estimate(now.p, now.g, now.c);
  assert.deepEqual([e.count, e.permit, e.total], [0, 0, 0]);
});
test('the front stays symmetrical while it is edited', () => {
  const p = openVersion(defaultDoc());
  for (const [k, v] of [
    ['unitWidth', 2],
    ['windowWidth', 1.4],
    ['windowEdge', 0.6],
    ['length', 7.6],
    ['landingWidth', 3],
    ['stepWidth', 2],
  ] as const)
    writeFront(p, k, v);
  const [a, d, b] = p.house.openings.filter((o) => o.section === 'front'),
    s = p.house.porches.find((x) => x.section === 'front')!;
  near(d.offset + d.width / 2, 3.8);
  near(a.offset, 0.6);
  near(b.offset + b.width, 7);
  near(s.offset + s.width / 2, 3.8);
  near(s.stepOffset + s.stepWidth / 2, s.width / 2);
  near(readFront(p)!.windowWidth, 1.4);
});
test('a saved version never changes: editing it starts the next one', () => {
  const doc = defaultDoc(),
    p = openVersion(doc);
  writeFront(p, 'windowWidth', 1.3);
  const a = commit(doc, normalizePlan(p));
  assert.equal(a.from, 'New front');
  assert.equal(a.doc.versions.length, 3);
  assert.equal(a.doc.versions.at(-1)!.name, 'New front 2');
  assert.deepEqual(
    a.doc.versions.find((v) => v.id === 'front-1'),
    doc.versions.find((v) => v.id === 'front-1'),
  );
  const q = openVersion(a.doc);
  near(readFront(q)!.windowWidth, 1.3);
  writeFront(q, 'windowWidth', 1.2);
  const b = commit(a.doc, normalizePlan(q));
  assert.equal(b.from, undefined);
  assert.equal(b.doc.versions.length, 3);
  assert.deepEqual(commit(b.doc, openVersion(b.doc)).doc, b.doc);
  assert.equal(nextName('New front 2', ['New front 2', 'New front 3']), 'New front 4');
});
test('prices and the lot are shared by every version, and quantities are not', () => {
  const doc = defaultDoc(),
    p = openVersion(doc);
  p.costs.items.window = { price: 900 };
  p.property.lotWidth = 15;
  const a = commit(doc, normalizePlan(p));
  assert.equal(a.from, undefined);
  assert.equal(openVersion(a.doc, 'sunroom').costs.items.window.price, 900);
  assert.equal(openVersion(a.doc, CURRENT).property.lotWidth, 15);
  const q = openVersion(a.doc);
  q.costs.items.window.qty = 5;
  const b = commit(a.doc, normalizePlan(q));
  assert.equal(b.from, 'New front');
  assert.equal(openVersion(b.doc).costs.items.window.qty, 5);
  assert.equal(openVersion(b.doc, 'front-1').costs.items.window.qty, undefined);
});
test('correcting the current house carries over to every version', () => {
  const doc = { ...defaultDoc(), active: CURRENT },
    p = openVersion(doc);
  p.house.sections[0].peak = 4.6;
  p.house.floorHeight = 0.65;
  p.house.openings.find((o) => o.wall === 'left' && o.section === 'main')!.width = 0.9;
  const { doc: d } = commit(doc, normalizePlan(p)),
    f = openVersion(normalizeDoc(d), 'front-1').house;
  near(f.sections[0].peak, 4.6);
  near(f.sections[1].peak, 4.6);
  near(f.sections[1].width, 8);
  near(f.floorHeight, 0.65);
  near(f.openings.find((o) => o.wall === 'left')!.width, 0.9);
  assert.deepEqual([...compareHouses(d.house, f).sections], ['front']);
  assert.equal(f.openings.filter((o) => o.type === 'entry').length, 1);
});
test('exported files open again unchanged', () => {
  const d = defaultDoc();
  assert.deepEqual(normalizeDoc(JSON.parse(JSON.stringify(d))), d);
});
test('edits saved before versions existed are kept', () => {
  const { versions: _v, active: _a, ...old } = structuredClone(file),
    base = JSON.stringify(old),
    plan = structuredClone(old) as { sunroom: { show?: boolean; wallHeight: number }; property: { lotWidth: number } };
  delete plan.sunroom.show;
  plan.sunroom.wallHeight = 2.4;
  plan.property.lotWidth = 15;
  const { doc, updated } = loadDoc({ base, plan });
  assert.ok(updated);
  assert.equal(doc.active, 'front-1');
  assert.deepEqual(
    doc.versions.map((v) => v.name),
    ['Sunroom idea', 'New front'],
  );
  near(doc.versions[0].sunroom.wallHeight, 2.4);
  near(doc.property.lotWidth, 15);
  assert.deepEqual(doc.house, defaultDoc().house);
});
test('an updated plan file adds its new version and leaves saved ones alone', () => {
  const older = structuredClone(file);
  older.versions = older.versions.filter((v) => v.id !== 'front-1');
  older.active = 'sunroom';
  let mine = normalizeDoc(older);
  const p = openVersion(mine);
  p.sunroom.width = 4;
  mine = commit(mine, normalizePlan(p)).doc;
  const { doc } = loadDoc({ base: JSON.stringify(older), plan: mine });
  assert.deepEqual(doc.versions.map((v) => v.name).sort(), ['New front', 'Sunroom idea', 'Sunroom idea 2']);
  near(doc.versions.find((v) => v.name === 'Sunroom idea 2')!.sunroom.width, 4);
});

const raised = (peak: number, edit?: (p: Plan) => void) => {
  const doc = defaultDoc(),
    p = openVersion(doc);
  writeFront(p, 'matchPeak', false);
  writeFront(p, 'peak', peak);
  edit?.(p);
  return open(undefined, commit(doc, normalizePlan(p)).doc);
};
test('a front roof of any height connects to the main roof', () => {
  for (const peak of [3.6, 4.3, 4.83, 4.84, 4.95, 5.83, 7.5, 9]) {
    const {
        p: { house },
      } = raised(peak),
      [main, front] = house.sections,
      m = roofShape(house, main),
      r = gableRoof(house, front),
      top = roofTop(house, front),
      back = r.ends[1];
    assert.ok(back.join, `joined at ${peak}`);
    near(back.eave, m.rect.z0, 0.01);
    assert.ok(back.ridge > front.z, 'the ridge runs back over the house');
    // Every corner where the new roof ends lies on the main roof, and none of it sticks out behind the main ridge.
    const ends = r.faces.flatMap((f) => f.pts).filter(([, , z]) => z > front.z - 0.1),
      landing = ends.filter(([, y, z]) => peak <= m.peak || z > back.ridge + 1e-6 || y < peak - 1e-6);
    for (const [x, y, z] of landing) near(y, m.at(x, z), 0.02);
    for (const [, , z] of ends) assert.ok(z <= m.mid + 1e-6);
    // No step at the main ridge: the new roof has come down to it.
    for (const x of [r.mid - 3, r.mid - 1, r.mid, r.mid + 1, r.mid + 3])
      assert.ok(top(x, m.mid - 1e-6) <= m.peak + 0.001, `no wall at the ridge for ${peak}`);
    for (const f of r.faces) {
      const [a, b, c] = f.pts,
        n = (q: number[]) =>
          (b[0] - a[0]) * ((c[1] - a[1]) * (q[2] - a[2]) - (c[2] - a[2]) * (q[1] - a[1])) -
          (b[1] - a[1]) * ((c[0] - a[0]) * (q[2] - a[2]) - (c[2] - a[2]) * (q[0] - a[0])) +
          (b[2] - a[2]) * ((c[0] - a[0]) * (q[1] - a[1]) - (c[1] - a[1]) * (q[0] - a[0]));
      for (const q of f.pts) near(n(q), 0, 1e-6);
    } // flat faces
  }
});
test('raising the front roof updates skylights and materials', () => {
  const low = open('front-1'),
    high = raised(5.83),
    qty = (o: ReturnType<typeof open>, id: string) => takeoff(o.p, o.g, o.c).find((l) => l.id === id)!.qty;
  assert.equal(skylights(low.now.house, low.p.house, low.c).lost, 1);
  assert.deepEqual(skylights(high.now.house, high.p.house, high.c), { lost: 2, vents: 2, gap: Infinity });
  // Two sides and the end that slopes down to the main ridge, 1.573 m wide on each side of the middle.
  const k = 2.67 / 4.2,
    w = 1 / k,
    ridge = 13.6325 - 7.14,
    eave = 9.215 - 7.14,
    plan = 2 * (((ridge - w + ridge) / 2) * w + ((ridge + eave) / 2) * (4.2 - w)) + w * w;
  near(qty(high, 'shingle'), plan * Math.hypot(1, k) * 10.7639 * 1.1, 0.3);
  assert.ok(qty(high, 'overbuild') > qty(low, 'overbuild'));
  assert.deepEqual(
    high.rules.filter((r) => r.status === 'fail').map((r) => r.title),
    [],
  );
});
test('a tall part beside a low roof keeps its own end wall', () => {
  const {
    p: { house },
  } = raised(9, (p) => {
    p.house.sections[1].wallHeight = 5;
  });
  assert.equal(roofJoin(house, house.sections[1], 'back'), null);
});

// ---- Adding things by hand ----
const newFront = () => openVersion(defaultDoc(), 'front-1').house;
const each = (house: House, f: (list: ItemList, o: Item, i: number) => void) => {
  for (const list of ['openings', 'porches', 'details'] as const) house[list].forEach((o, i) => f(list, o, i));
};
/** Change the new front by hand, and get everything the app works out from it. */
const built = (edit: (h: House) => void, id = 'front-1') => {
  const doc = { ...defaultDoc(), active: id },
    p = openVersion(doc);
  edit(p.house);
  const { doc: next } = commit(doc, normalizePlan(p));
  return open(next.active, next);
};
const cost = (r: ReturnType<typeof open>, id: string) => takeoff(r.p, r.g, r.c).find((l) => l.id === id)?.qty;

test('everything already on the house fits where it is', () => {
  for (const id of [CURRENT, 'front-1', 'sunroom']) {
    const { house } = openVersion(defaultDoc(), id);
    each(house, (list, o, i) => assert.equal(problem(house, list, o, i), null, `${id} ${list} ${i}`));
  }
});
test('putting something back where it was changes nothing', () => {
  for (const id of [CURRENT, 'front-1']) {
    const { house } = openVersion(defaultDoc(), id);
    each(house, (list, o, i) => {
      if ('type' in o && o.type === 'peakCap') return;
      const { item } = placeAt(house, list, o, spotOf(house, list, o), { skip: i, snap: 0, grid: 0.001 })!;
      for (const [k, v] of Object.entries(item))
        if (typeof v === 'number') near(v, (o as unknown as Record<string, number>)[k], 0.0015);
        else assert.equal(v, (o as unknown as Record<string, unknown>)[k]);
    });
  }
});
test('a new window lands under the mouse, lines up, and stays on the wall', () => {
  const house = newFront(),
    make = () => TOOLS.window.make(house) as Opening,
    put = (u: number, y: number, snap = 0.08, wall: Wall = 'right') =>
      placeAt(house, 'openings', make(), { on: 'wall', section: 'main', wall, u, y }, { snap })!;
  const a = put(3, 2, 0).item;
  near(a.offset + a.width / 2, 3);
  near(a.sill + a.height / 2 + house.floorHeight, 2);
  assert.equal(a.wall, 'right');
  assert.equal(problem(house, 'openings', a), null);
  // The front windows reach 2.86 m above the ground: close to that, its top jumps to the same height.
  const b = put(3, 2.86 - 0.6 + 0.05);
  near(house.floorHeight + b.item.sill + b.item.height, 2.86);
  assert.ok(b.guides.some((g) => 'y' in g));
  const c = put(2.2, 2);
  near(c.item.offset + 0.5, 2.225);
  assert.ok(c.guides.some((g) => 'u' in g)); // the middle of the whole 10.55 m side, old and new
  const d = put(-1, 9).item;
  near(d.offset, 0.1);
  assert.equal(problem(house, 'openings', d), null);
  assert.ok(house.floorHeight + d.sill + d.height < wallTop(house, house.sections[0], 'right', d.offset)); // the side wall carries on up under the roof
  assert.equal(placeAt(house, 'openings', make(), { on: 'roof', x: 9, z: 14 }), null);
});
test('things that overlap or stick out say so', () => {
  const house = newFront(),
    w = TOOLS.window.make(house) as Opening,
    at = (o: Partial<Opening>) => problem(house, 'openings', { ...w, section: 'front', wall: 'front', ...o });
  assert.match(at({ offset: 1.5 })!, /overlaps a window/);
  assert.match(at({ offset: 3.4 })!, /overlaps a door/);
  assert.match(at({ offset: 7.6 })!, /past the end/);
  assert.match(at({ offset: 1, width: 9 })!, /wider/);
  assert.match(at({ offset: 0.2, width: 0.5, sill: 2 })!, /above the top/);
  assert.equal(
    problem(house, 'openings', { ...w, section: 'main', wall: 'front', offset: 2 }),
    'There is no outside wall here.',
  );
  const number = house.details.find((d) => d.type === 'number')!;
  assert.equal(
    at({ offset: number.offset - 0.2, width: 0.4, height: 0.4, sill: number.height - 0.9 }),
    'It overlaps the house number.',
  );
  // Under the peak there's room for a window above the door, but not at the ends of the wall.
  assert.equal(at({ offset: 3.6, width: 0.8, height: 0.7, sill: 2.6 }), null);
  const s = house.sections[1];
  near(wallTop(house, s, 'front', 4), 4.67, 0.001);
  near(wallTop(house, s, 'left', 1), 3);
});
test('skylights keep their real size on any slope and can’t sit across a ridge', () => {
  const house = newFront(),
    sky = TOOLS.skylight.make(house) as House['details'][number],
    put = (x: number, z: number) =>
      placeAt(house, 'details', sky, { on: 'roof', x, z }, { snap: 0, size: { across: 0.6, up: 1.2 } })!.item;
  const back = put(9, 16);
  assert.equal(back.section, 'main');
  near(back.width, 0.6);
  near(back.depth, 1.2 / Math.hypot(1, 1.67 / 4.4175), 0.001);
  assert.equal(problem(house, 'details', back), null);
  const side = put(7.2, 8.5);
  assert.equal(side.section, 'front');
  near(side.depth, 0.6);
  near(roofSize(house, side).up, 1.2, 0.001);
  near(roofSize(house, side).across, 0.6, 0.001);
  const big = resizeOnRoof(house, side, { across: 0.8, up: 1 });
  near(big.x + big.width / 2, side.x + side.width / 2);
  near(roofSize(house, big).up, 1, 0.001);
  assert.match(problem(house, 'details', put(9.3, 8.5))!, /bend/);
  assert.match(problem(house, 'details', put(9, 17.9))!, /edge/);
  assert.equal(placeAt(house, 'details', sky, { on: 'roof', x: 1, z: 1 }), null);
  const onGarage = put(2.5, 25);
  assert.equal(onGarage.section, 'garage');
  assert.equal(problem(house, 'details', onGarage), null);
});
test('a vent goes on the roof or on a wall', () => {
  const house = newFront(),
    vent = TOOLS.vent.make(house) as House['details'][number];
  assert.equal(placeAt(house, 'details', vent, { on: 'roof', x: 9, z: 16 })!.item.type, 'vent');
  const w = placeAt(house, 'details', vent, { on: 'wall', section: 'main', wall: 'back', u: 2, y: 1.5 })!.item;
  assert.equal(w.type, 'wallVent');
  near(w.offset, 2);
  near(w.height, 1.5);
  assert.equal(problem(house, 'details', w), null);
  assert.equal(placeAt(house, 'details', w, { on: 'roof', x: 9, z: 16 })!.item.type, 'vent');
});
test('distances beside a window run to its neighbours and the ends of the wall', () => {
  const house = newFront(),
    [left] = house.openings,
    g = gaps(house, 'openings', left, 0);
  assert.deepEqual(
    g.map((x) => +x.length.toFixed(3)),
    [1.02, 1.005, 0.6],
  ); // wall end, door, floor
});
test('flush walls of the old house and the new front count as one wall', () => {
  const house = newFront(),
    w = { ...(TOOLS.window.make(house) as Opening), section: 'main', wall: 'right' as const };
  const flat = flatWall(house, 'main', 'right', 1)!;
  near(flat.u0, -3.05);
  near(flat.u1, 7.5);
  assert.equal(flat.parts.length, 2);
  near(gaps(house, 'openings', { ...w, offset: 1 })[0].length, 4.05); // to the front corner, past the joint
  house.openings.push({ ...w, section: 'front', offset: 1 }); // it ends 1.05 m before the joint
  near(gaps(house, 'openings', { ...w, offset: 1 })[0].length, 2.05);
  assert.match(problem(house, 'openings', { ...w, offset: -0.4 })!, /joint/);
  assert.match(problem(house, 'openings', { ...w, offset: 7 })!, /past the end/);
  assert.equal(flatWall(house, 'main', 'back', 1)!.parts.length, 1);
  assert.equal(flatWall(house, 'main', 'front', 1), null);
});
test('a door takes its steps along, and a door without steps is noticed', () => {
  const { p, rules } = built((h) => {
    const i = h.openings.findIndex((o) => o.type === 'door'),
      was = h.openings[i],
      now = { ...was, offset: was.offset + 1 };
    carrySteps(h, was, now);
    h.openings[i] = now;
  });
  near(p.house.porches.find((x) => x.name === 'Side steps')!.offset, 3.75);
  assert.ok(!rules.some((r) => r.title === 'Door without steps'));
  const back = built((h) => {
    h.openings.push({ ...(TOOLS.patio.make(h) as Opening), section: 'main', wall: 'back', offset: 3 });
  });
  assert.equal(find(back, 'Door without steps').status, 'warn');
  assert.ok(!hasSteps(back.p.house, back.p.house.openings.at(-1)!));
  assert.ok(hasSteps(back.p.house, back.p.house.openings[1]));
});
test('one window cut into a standing wall costs a window, not a wall', () => {
  const add = (h: House) => {
      h.openings.push({ ...(TOOLS.window.make(h) as Opening), section: 'main', wall: 'back', offset: 2 });
    },
    r = built(add, CURRENT);
  assert.equal(r.c.any, false); // a correction to the current house isn't a change to pay for
  const doc = { ...defaultDoc(), active: 'sunroom' },
    p = openVersion(doc);
  p.sunroom.show = false;
  add(p.house);
  const one = open(undefined, commit(doc, normalizePlan(p)).doc),
    ids = takeoff(one.p, one.g, one.c).map((l) => l.id);
  assert.deepEqual([one.c.cuts.length, one.c.sections.size, one.c.patch], [1, 0, 0]);
  assert.equal(cost(one, 'window-100x120'), 1);
  for (const id of ['shingle', 'siding', 'drywall', 'concrete', 'truss', 'electrical'])
    assert.ok(!ids.includes(id), id);
  for (const id of ['header', 'stud', 'trim', 'flash-tape']) assert.ok(ids.includes(id), id);
  assert.equal(estimate(one.p, one.g, one.c).permit, 200);
  assert.equal(find(one, 'New holes in existing walls').status, 'todo');
  assert.equal(find(one, 'Glass facing the rear lot line').status, 'pass');
  assert.ok(
    !one.rules.some((x) =>
      ['Call before you dig', 'Roof and beams need a designer', 'Amount of glass'].includes(x.title),
    ),
  );
});
test('a window added to the new front version leaves the rest of its quantities alone', () => {
  const was = open('front-1'),
    now = built((h) => {
      h.openings.push({ ...(TOOLS.window.make(h) as Opening), section: 'front', wall: 'right', offset: 1 });
    });
  assert.deepEqual([now.c.cuts.length, now.c.walls.filter((w) => w.kept).length], [1, 1]);
  for (const id of ['siding', 'drywall', 'shingle', 'concrete']) assert.equal(cost(now, id), cost(was, id), id);
  assert.equal(cost(now, 'window-100x120'), 1);
  assert.equal(cost(now, 'window-110x156'), 2);
});
test('closing an old hole needs wall, and a bigger window in its place doesn’t', () => {
  const door = (h: House) => h.openings.findIndex((o) => o.type === 'door'),
    gone = built((h) => {
      h.openings.splice(door(h), 1);
    }),
    wider = built((h) => {
      const o = h.openings[door(h)];
      o.offset -= 0.2;
      o.width += 0.4;
    });
  near(gone.c.patch, 0.8 * 2.06);
  near(wider.c.patch, 0);
  assert.ok(cost(gone, 'siding')! > cost(open('front-1'), 'siding')!);
  assert.equal(cost(wider, 'siding'), cost(open('front-1'), 'siding'));
});
test('too much glass near a lot line and small bedroom windows are caught', () => {
  const win = (h: House, o: Partial<Opening>) => {
    h.openings.push({ ...(TOOLS.window.make(h) as Opening), section: 'main', wall: 'right', offset: 1, ...o });
  };
  assert.equal(
    find(
      built((h) => win(h, {})),
      'Glass facing the right lot line',
    ).status,
    'pass',
  );
  assert.equal(
    find(
      built((h) => win(h, { width: 5.5, height: 2, sill: 0.1 })),
      'Glass facing the right lot line',
    ).status,
    'pass',
  );
  const near_ = open(
    undefined,
    (() => {
      const doc = defaultDoc(),
        p = openVersion(doc);
      p.property.lotWidth = 14.2;
      win(p.house, {});
      return commit(doc, normalizePlan(p)).doc;
    })(),
  );
  assert.equal(find(near_, 'Glass facing the right lot line').status, 'fail');
  assert.equal(
    find(
      built((h) => win(h, { bedroom: true })),
      'Bedroom window for escape',
    ).status,
    'pass',
  );
  assert.equal(
    find(
      built((h) => win(h, { bedroom: true, height: 0.5 })),
      'Bedroom window for escape',
    ).status,
    'warn',
  );
  assert.equal(
    find(
      built((h) => win(h, { bedroom: true, sill: 1.05 })),
      'Bedroom window for escape',
    ).status,
    'warn',
  );
  assert.equal(
    find(
      built((h) => win(h, { offset: 7 })),
      'Windows and doors that don’t fit',
    ).status,
    'fail',
  );
});
test('moving a skylight isn’t blamed on the new roof', () => {
  const { rules } = built((h) => {
    const d = h.details[0];
    d.x += 0.02;
    d.z += 4.5;
  });
  assert.ok(!/covers 2/.test(find({ rules }, 'Skylights and vents in the way').detail));
  assert.equal(
    cost(
      built((h) => {
        h.details.push(
          placeAt(
            h,
            'details',
            TOOLS.skylight.make(h) as House['details'][number],
            { on: 'roof', x: 9, z: 16 },
            { size: { across: 0.6, up: 1.2 } },
          )!.item,
        );
      }),
      'skylight-60x120',
    ),
    1,
  );
});
test('the Front tab leaves alone what was moved by hand', () => {
  const p = openVersion(defaultDoc()),
    [w, d] = p.house.openings;
  d.offset = 4.5;
  writeFront(p, 'leafHeight', 2.1);
  near(d.offset, 4.5);
  near(readFront(p)!.windowWidth, 1.1);
  w.offset = 0.5;
  assert.equal(readFront(p)!.windowWidth, 0);
  writeFront(p, 'length', 7.8);
  near(w.offset, 0.5);
  near(d.offset, 4.5);
  writeFront(p, 'unitWidth', 1.95);
  near(d.offset, 4.4);
});
