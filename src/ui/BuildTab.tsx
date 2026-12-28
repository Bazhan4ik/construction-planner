import { type ReactNode, useState } from 'react';
import type { Detail, House, Item, ItemList, Opening, Porch, Wall } from '../model/types.ts';
import { ITEM_LISTS } from '../model/types.ts';
import { onRoof, openWalls, roofedOver, sectionRect } from '../model/geometry.ts';
import { OPENING_NAMES, TOOLS, type ToolId, nameOf, whereIs } from '../model/catalog.ts';
import {
  flatWall,
  hasSteps,
  isDoor,
  isFixed,
  placeAt,
  problem,
  resizeOnRoof,
  roofSize,
  wallBox,
} from '../model/placement.ts';
import {
  addPart,
  addSteps,
  copySelected,
  edit,
  editItem,
  editTool,
  isCurrent,
  moveItem,
  newVersion,
  pickTool,
  placeOn,
  removePart,
  removeSelected,
  select,
  slideItem,
  useStore,
  versionName,
} from '../store.ts';
import { Check, Color, Grid, Length, Pick, Text, bind, numbers, useLength } from './fields.tsx';

export const GLASS = { none: 'No glass', plain: 'Plain window', split: 'Split window', leaded: 'Decorative window' };
const MATERIAL = { concrete: 'Concrete', wood: 'Wood' },
  RAIL = { none: 'None', left: 'Left', right: 'Right', both: 'Both sides' };
const WALL = { front: 'Front wall', back: 'Back wall', left: 'Left wall', right: 'Right wall' };
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Every outside wall something can go on, by name. */
function wallOptions(house: House): [string, string][] {
  const runs = [...new Map(openWalls(house).map((w) => [`${w.section}|${w.wall}`, w])).values()],
    order: Wall[] = ['front', 'left', 'right', 'back'];
  const part = (id: string) => house.sections.find((s) => s.id === id)!,
    same = (w: Wall) => runs.filter((r) => r.wall === w && !part(r.section).detached).length > 1;
  return runs
    .sort(
      (a, b) =>
        Number(part(a.section).detached) - Number(part(b.section).detached) ||
        order.indexOf(a.wall) - order.indexOf(b.wall),
    )
    .map((r) => [
      `${r.section}|${r.wall}`,
      `${WALL[r.wall]}${part(r.section).detached || same(r.wall) ? `, ${part(r.section).name}` : ''}`,
    ]);
}

export function BuildTab() {
  const { doc, tool, selection, plan } = useStore();
  const item = selection?.kind === 'item' ? plan.house[selection.list][selection.i] : undefined,
    part = selection?.kind === 'part' ? plan.house.sections.findIndex((s) => s.id === selection.id) : -1;
  return (
    <>
      {isCurrent(doc) && (
        <div className="callout spaced">
          <p>
            This is the house as it is now. Change it here only to correct it: every version follows. To plan something
            new, start a version.
          </p>
          <button onClick={newVersion}>Start a new version</button>
        </div>
      )}
      {tool ? (
        <ToolCard />
      ) : selection?.kind === 'item' && item ? (
        <ItemEditor key={`${selection.list}${selection.i}`} list={selection.list} i={selection.i} />
      ) : part >= 0 ? (
        <PartEditor key={part} i={part} />
      ) : (
        <Overview />
      )}
    </>
  );
}

function Overview() {
  const { house } = useStore((s) => s.plan),
    L = useLength(),
    f = bind(house, (c, k) => edit((p) => c(p.house), { merge: `house.${k}` }));
  const places = new Map<string, { list: ItemList; i: number; item: Item }[]>();
  for (const list of ITEM_LISTS)
    house[list].forEach((item, i) => {
      const w = capital(whereIs(house, list, item));
      places.set(w, [...(places.get(w) ?? []), { list, i, item }]);
    });
  return (
    <>
      <p className="callout spaced">
        <b>To add something,</b> pick it from the list over the house, then click the wall or roof where it goes.{' '}
        <b>To change something,</b> click it in the 3D view or in the list below.
      </p>
      <h2>Parts of the house</h2>
      <ul className="rows">
        {house.sections.map((s) => (
          <li key={s.id}>
            <button onClick={() => select({ kind: 'part', id: s.id })}>
              {s.name}
              <small>
                {L(s.width)} × {L(s.depth)}
              </small>
            </button>
          </li>
        ))}
      </ul>
      <div className="row">
        <button onClick={addPart}>Add a part of the house</button>
      </div>
      <h2>On the house</h2>
      {[...places].map(([place, items]) => (
        <div key={place} className="place">
          <h3>{place}</h3>
          <ul className="rows">
            {items.map(({ list, i, item }) => (
              <li key={`${list}${i}`}>
                <button onClick={() => select({ kind: 'item', list, i })}>
                  {nameOf(list, item)}
                  <ItemNote list={list} item={item} i={i} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <h2>Heights and colours</h2>
      <Grid>
        <Length label="Main floor above ground" {...f('floorHeight')} />
        <Length label="Bottom of siding above ground" {...f('foundationHeight')} />
        <Pick
          label="Siding"
          {...f('siding')}
          options={{ lap: 'Horizontal siding', brick: 'Brick', board: 'Board and batten', stucco: 'Stucco' }}
        />
        <Color label="Siding colour" {...f('sidingColor')} />
        <Color label="Roof colour" {...f('roofColor')} />
        <Color label="Roof edge colour" {...f('fasciaColor')} />
        <Color label="Window trim colour" {...f('trimColor')} />
        <Color label="Door colour" {...f('doorColor')} />
      </Grid>
    </>
  );
}
function ItemNote({ list, item, i }: { list: ItemList; item: Item; i: number }) {
  const { house } = useStore((s) => s.plan),
    L = useLength();
  if ('type' in item && item.type === 'skylight' && roofedOver(house, item)) return <small>Under the new roof</small>;
  if (problem(house, list, item, i)) return <small className="bad">Doesn’t fit</small>;
  if (list === 'details' && (item as Detail).type !== 'skylight') return null;
  const [w, h] =
    list === 'openings'
      ? [item.width, (item as Opening).height]
      : list === 'porches'
        ? [item.width, (item as Porch).depth]
        : [roofSize(house, item as Detail).across, roofSize(house, item as Detail).up];
  return (
    <small>
      {L(w)} × {L(h)}
    </small>
  );
}

function Head({
  title,
  sub,
  children,
  back = 'All parts',
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
  back?: string;
}) {
  return (
    <>
      <button
        className="back"
        onClick={() => {
          pickTool(null);
          select(null);
        }}
      >
        ‹ {back}
      </button>
      <h2 className="title">
        {title}
        {sub && <small>{sub}</small>}
      </h2>
      {children}
    </>
  );
}

/** What's about to be placed: its size, and a way to place it without the mouse. */
function ToolCard() {
  const tool = useStore((s) => s.tool)!,
    { house } = useStore((s) => s.plan),
    walls = wallOptions(house),
    roofs = house.sections.filter((s) => s.roof !== 'flat');
  const places: [string, string][] = [
    ...(tool.on.includes('wall') ? walls : []),
    ...(tool.on.includes('roof') ? roofs.map((s): [string, string] => [`roof|${s.id}`, `Roof, ${s.name}`]) : []),
  ];
  const [place, setPlace] = useState(places[0][0]),
    chosen = places.some(([k]) => k === place) ? place : places[0][0];
  const where = tool.on.length === 2 ? 'a wall or the roof' : tool.on[0] === 'roof' ? 'the roof' : 'a wall';
  return (
    <>
      <Head title={`Add: ${tool.name.toLowerCase()}`} back="Cancel" />
      <p className="callout">
        Click {where} in the 3D view. Drag to turn the view while you look for the spot. It lines up with what’s already
        there; hold Alt to place it freely.
      </p>
      <h2>Size</h2>
      <SizeFields list={tool.list} item={tool.item} tool={tool.id as ToolId} />
      <h2>Or place it from here</h2>
      <Grid>
        <Pick wide label="Where" value={chosen} onChange={setPlace} options={places} />
      </Grid>
      <div className="row">
        <button
          onClick={() => {
            const [a, b] = chosen.split('|');
            placeOn(a === 'roof' ? { roof: b } : { section: a, wall: b as Wall });
          }}
        >
          Add it there
        </button>
      </div>
    </>
  );
}
function SizeFields({ list, item, tool }: { list: ItemList; item: Item; tool: ToolId }) {
  const set = <T extends Item>(c: (o: T) => void) => editTool(c as (o: Item) => void);
  if (list === 'openings') {
    const o = item as Opening,
      f = bind(o, set);
    return (
      <Grid>
        <Length label="Width" min={0.2} {...f('width')} />
        <Length label="Height" min={0.2} {...f('height')} />
        <OpeningFields o={o} f={f} />
      </Grid>
    );
  }
  if (list === 'porches') {
    const f = bind(item as Porch, set);
    return (
      <Grid>
        <Length label="Landing width" min={0.3} {...f('width')} />
        <Length label="Landing depth" min={0.3} {...f('depth')} />
        <Length label="Steps width" min={0.3} {...f('stepWidth')} />
        <Pick label="Material" {...f('material')} options={MATERIAL} />
      </Grid>
    );
  }
  const f = bind(item as Detail, set);
  if (tool === 'skylight')
    return (
      <Grid>
        <Length label="Width" min={0.2} {...f('width')} />
        <Length label="Length up the slope" min={0.2} {...f('depth')} />
      </Grid>
    );
  return (
    <p className="note">
      {tool === 'vent'
        ? 'On the roof it’s a roof vent, and on a wall it’s a vent cover for a fan or dryer.'
        : 'This comes in one size.'}
    </p>
  );
}
/** What only some windows and doors have. */
function OpeningFields({ o, f }: { o: Opening; f: ReturnType<typeof bind<Opening>> }) {
  return (
    <>
      {(o.type === 'window' || o.type === 'patio') && (
        <Pick
          label="Panes side by side"
          {...f('panes')}
          options={numbers(1, 2, 3, 4, ...(o.panes > 4 ? [o.panes] : []))}
        />
      )}
      {o.type === 'entry' && (
        <>
          <Length label="Door itself, width" min={0.5} {...f('leaf')} />
          <Length label="Door itself, height" min={1.2} {...f('leafHeight')} />
        </>
      )}
      {(o.type === 'door' || o.type === 'entry') && <Pick label="Window in the door" {...f('glass')} options={GLASS} />}
      {o.type === 'window' && <Check label="Bedroom window" {...f('bedroom')} />}
    </>
  );
}

function ItemEditor({ list, i }: { list: ItemList; i: number }) {
  const { house } = useStore((s) => s.plan),
    item = house[list][i],
    why = problem(house, list, item, i),
    type = 'type' in item ? item.type : 'steps';
  const copies = type in TOOLS || type === 'wallVent',
    cover = 'type' in item && item.type === 'skylight' && roofedOver(house, item);
  return (
    <>
      <Head title={nameOf(list, item)} sub={capital(whereIs(house, list, item))} />
      {why && (
        <p className="problem" role="status">
          {cover ? 'The new roof covers this skylight, so it comes out.' : why}
        </p>
      )}
      {!isFixed(item) && !cover && (
        <p className="note">Drag it in the 3D view to move it, or use the arrow keys for 1 cm steps (10 with Shift).</p>
      )}
      {list === 'openings' ? (
        <OpeningEditor i={i} />
      ) : list === 'porches' ? (
        <PorchEditor i={i} />
      ) : (
        <DetailEditor i={i} />
      )}
      <div className="row">
        {copies && <button onClick={copySelected}>Copy</button>}
        {list === 'openings' &&
          isDoor(item) &&
          (item as Opening).type !== 'garage' &&
          !hasSteps(house, item as Opening) && <button onClick={() => addSteps(i)}>Add steps</button>}
        <button className="quiet" onClick={removeSelected}>
          Remove
        </button>
      </div>
    </>
  );
}
/** Which wall it's on, and how far along. */
function OnWall({ list, i }: { list: ItemList; i: number }) {
  const { house } = useStore((s) => s.plan),
    item = house[list][i],
    box = wallBox(house, list, item),
    run = flatWall(house, item.section, item.wall, (box.u0 + box.u1) / 2);
  const slide = (by: number) => slideItem(list, i, { offset: item.offset + by });
  return (
    <>
      <Pick
        wide
        label="Wall"
        value={`${item.section}|${item.wall}`}
        options={wallOptions(house)}
        onChange={(v) => {
          const [section, wall] = v.split('|'),
            got = placeAt(
              house,
              list,
              item,
              { on: 'wall', section, wall: wall as Wall, u: (box.u0 + box.u1) / 2, y: (box.y0 + box.y1) / 2 },
              { skip: i, snap: 0 },
            );
          if (got) moveItem(list, i, got.item);
        }}
      />
      <Length
        label="From the left corner"
        min={-3}
        value={box.u0 - (run?.u0 ?? 0)}
        onChange={(v) => slide(v - (box.u0 - (run?.u0 ?? 0)))}
      />
      {run && (
        <Length
          label="From the right corner"
          min={-3}
          value={run.u1 - box.u1}
          onChange={(v) => slide(run.u1 - box.u1 - v)}
        />
      )}
    </>
  );
}
function OpeningEditor({ i }: { i: number }) {
  const { house } = useStore((s) => s.plan),
    o = house.openings[i],
    f = bind(o, (c, k) => editItem('openings', i, c, k));
  // A wider window grows evenly to both sides, so it stays where it was put.
  const width = (v: number) =>
    editItem(
      'openings',
      i,
      (q) => {
        q.offset += (q.width - v) / 2;
        q.width = v;
      },
      'width',
    );
  return (
    <>
      <Grid>
        <Length label="Width" min={0.2} value={o.width} onChange={width} />
        <Length label="Height" min={0.2} {...f('height')} />
        <OpeningFields o={o} f={f} />
      </Grid>
      <h2>Position, seen from outside</h2>
      <Grid>
        <OnWall list="openings" i={i} />
        <Length label="Bottom above the main floor" min={-3} {...f('sill')} />
        <Pick label="Type" {...f('type')} options={OPENING_NAMES} />
      </Grid>
    </>
  );
}
function PorchEditor({ i }: { i: number }) {
  const p = useStore((s) => s.plan).house.porches[i],
    f = bind(p, (c, k) => editItem('porches', i, c, k));
  return (
    <>
      <Grid>
        <Text label="Name" {...f('name')} />
        <Pick label="Material" {...f('material')} options={MATERIAL} />
        <Length
          label="Landing width"
          min={0.3}
          value={p.width}
          onChange={(v) =>
            editItem(
              'porches',
              i,
              (q) => {
                q.offset += (q.width - v) / 2;
                q.width = v;
              },
              'width',
            )
          }
        />
        <Length label="Landing depth" min={0.3} {...f('depth')} />
        <Length label="Height above ground" {...f('height')} />
        <Length label="Steps width" min={0.3} {...f('stepWidth')} />
        <Length label="Steps from its left end" {...f('stepOffset')} />
        <Length label="Depth of one step" min={0.15} {...f('stepRun')} />
        <Pick label="Rail on the steps" {...f('stepRail')} options={RAIL} />
        <Length label="Railing height" min={0.4} {...f('railHeight')} />
        <Check label="Railings" {...f('rails')} />
      </Grid>
      <h2>Position, seen from outside</h2>
      <Grid>
        <OnWall list="porches" i={i} />
      </Grid>
    </>
  );
}
function DetailEditor({ i }: { i: number }) {
  const { house } = useStore((s) => s.plan),
    d = house.details[i],
    s = house.sections.find((q) => q.id === d.section)!,
    f = bind(d, (c, k) => editItem('details', i, c, k));
  if (d.type === 'peakCap')
    return (
      <Grid>
        <Length label="Width" min={0.1} {...f('width')} />
      </Grid>
    );
  if (onRoof(d)) {
    const size = roofSize(house, d),
      resize = (change: Partial<typeof size>) =>
        editItem('details', i, (q, p) => Object.assign(q, resizeOnRoof(p.house, q, { ...size, ...change })), 'size'),
      r = sectionRect(s);
    return (
      <>
        <Grid>
          <Length label="Width" min={0.1} value={size.across} onChange={(across) => resize({ across })} />
          <Length label="Length up the slope" min={0.1} value={size.up} onChange={(up) => resize({ up })} />
        </Grid>
        <h2>Position, seen from above</h2>
        <Grid>
          <Length label={`From the left wall of “${s.name}”`} min={-3} max={r.x1 - r.x0} {...f('x')} />
          <Length label={`From the front wall of “${s.name}”`} min={-3} max={r.z1 - r.z0} {...f('z')} />
        </Grid>
      </>
    );
  }
  return (
    <>
      <Grid>
        {d.type === 'number' && <Text label="Number" maxLength={6} {...f('text')} />}
        {d.type === 'wallVent' && <Length label="Size" min={0.05} {...f('width')} />}
        {d.type === 'downspout' ? (
          <Length label="Top above ground" {...f('top')} />
        ) : (
          <Length label="Height above ground" {...f('height')} />
        )}
        {d.type === 'meter' && <Length label="Top of its pipe above ground" {...f('top')} />}
      </Grid>
      <h2>Position, seen from outside</h2>
      <Grid>
        <OnWall list="details" i={i} />
      </Grid>
    </>
  );
}

function PartEditor({ i }: { i: number }) {
  const {
      plan: { house },
      doc,
    } = useStore(),
    s = house.sections[i],
    f = bind(s, (c, k) => edit((p) => c(p.house.sections[i]), { merge: `part.${s.id}.${k}` }));
  return (
    <>
      <Head title={s.name} sub={s.garage ? 'Garage' : i ? 'Part of the house' : 'Main part of the house'} />
      <Grid>
        <Length label="Width, side to side" min={0.5} {...f('width')} />
        <Length label="Depth, front to back" min={0.5} {...f('depth')} />
        <Length label="Floor up to the eaves" min={0.5} {...f('wallHeight')} />
        {s.roof !== 'flat' && !s.matchPeak && <Length label="Roof peak above ground" {...f('peak')} />}
        {i > 0 && !s.detached && s.roof !== 'flat' && (
          <Check label="Peak as high as the main roof" {...f('matchPeak')} />
        )}
      </Grid>
      <h2>Roof</h2>
      <Grid>
        <Pick label="Shape" {...f('roof')} options={{ gable: 'Gable', hip: 'Hip', flat: 'Flat' }} />
        {s.roof === 'gable' && (
          <Pick label="Ridge runs" {...f('ridge')} options={{ side: 'Side to side', front: 'Front to back' }} />
        )}
        <Length label="Overhang, front" {...f('overhangFront')} />
        <Length label="Overhang, back" {...f('overhangBack')} />
        <Length label="Overhang, left" {...f('overhangLeft')} />
        <Length label="Overhang, right" {...f('overhangRight')} />
      </Grid>
      <h2>Position and use</h2>
      <Grid>
        <Length label="From the left lot line" {...f('x')} />
        <Length label="From the front lot line" {...f('z')} />
        <Text label="Name" {...f('name')} />
        <Check label="This is a garage" {...f('garage')} />
        <Check label="Separate from the house" {...f('detached')} />
      </Grid>
      {house.sections.length > 1 && (
        <div className="row">
          <button className="quiet" onClick={() => removePart(s.id)}>
            Remove this part
          </button>
        </div>
      )}
      {!isCurrent(doc) && (
        <p className="note" style={{ marginTop: 14 }}>
          This only changes “{versionName(doc)}”. To correct a measurement of the real house, open “Current house”
          first.
        </p>
      )}
    </>
  );
}
