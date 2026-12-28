import { useEffect, useRef } from 'react';
import { TOOLS, type ToolId } from '../model/catalog.ts';
import { type Options, type Show, type View, createScene } from '../scene/scene.ts';
import {
  isCurrent,
  lookFrom,
  moveItem,
  pickTool,
  placeItem,
  select,
  setLook,
  setShow,
  setTab,
  stage,
  useStore,
  versionName,
} from '../store.ts';
import { download } from './download.ts';
import { TOOL_ICONS } from './icons.tsx';

const VIEWS: Partial<Record<View, string>> = {
  bird: 'Bird’s eye',
  top: 'Top down',
  street: 'From the street',
  front: 'Front',
  back: 'Back',
  left: 'Left',
  right: 'Right',
};
const ROOM_VIEWS: Partial<Record<View, string>> = { sunroom: 'Sunroom', inside: 'Inside' };
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const YARDS = { back: 'Rear yard', left: 'Left side yard', right: 'Right side yard', front: 'Front yard' };

/** Runs the 3D scene, and keeps it in step with the store. */
function useScene() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { getState, setState, subscribe } = useStore,
      first = getState();
    const scene = createScene(
      host.current!,
      { show: first.show, ...first.look },
      {
        walk: (walking) => setState({ walking, ...(walking && { tool: null, hint: null }) }),
        select,
        place: placeItem,
        move: moveItem,
        openSunroom: () => setTab('sunroom'),
        hint: (hint) => {
          if (getState().hint !== hint) setState({ hint });
        },
      },
    );
    // The model, then the view options, then what's picked: once per frame, however often the store changes.
    let done: typeof first | null = null,
      frame = 0;
    const sync = () => {
      frame = 0;
      const s = getState(),
        was = done;
      done = s;
      if (s.geo !== was?.geo)
        scene.setPlan(
          s.plan,
          s.geo,
          s.today,
          s.change,
          new Set(
            Object.entries(YARDS)
              .filter(([, title]) => s.rules.some((r) => r.status === 'fail' && r.title === title))
              .map(([side]) => side),
          ),
        );
      if (s.show !== was?.show) scene.set('show', s.show);
      for (const k of Object.keys(s.look) as (keyof typeof s.look)[]) scene.set(k, s.look[k] as Options[typeof k]);
      const on = s.tab === 'build' && !s.walking && (s.show !== 'now' || isCurrent(s.doc));
      if (
        !was ||
        s.tool !== was.tool ||
        s.selection !== was.selection ||
        s.tab !== was.tab ||
        s.show !== was.show ||
        s.walking !== was.walking ||
        s.geo !== was.geo
      )
        scene.edit({ on, tool: s.tool, selection: s.selection });
    };
    sync();
    scene.goTo(first.view, true);
    const stop = subscribe(() => {
      frame ||= requestAnimationFrame(sync);
    });
    Object.assign(stage, {
      goTo: scene.goTo,
      walk: scene.startWalk,
      picture: scene.picture,
      cancelDrag: scene.cancelDrag,
    });
    let open = true;
    void document.fonts.ready.then(() => {
      if (open) scene.relabel();
    });
    return () => {
      open = false;
      stop();
      cancelAnimationFrame(frame);
      for (const k of Object.keys(stage)) delete stage[k as keyof typeof stage];
      scene.dispose();
    };
  }, []);
  return host;
}

export function Viewport() {
  const host = useScene(),
    { doc, plan, show, look, view, walking, tab, tool } = useStore();
  const shows: [Show, string][] = isCurrent(doc)
    ? [['now', 'Current']]
    : [
        ['now', 'Current'],
        ['next', versionName(doc)],
        ['both', 'See-through'],
      ];
  const guesses = [
    !plan.property.measured && 'lot size, garage',
    doc.active === 'front-1' && 'windows, door height, steps',
    doc.active === 'sunroom' && 'sunroom',
  ]
    .filter(Boolean)
    .join(', ');
  const h = Math.floor(look.hour),
    clock = `${h % 12 || 12}:${String(Math.round((look.hour % 1) * 60)).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const save = async () => {
    const image = await stage.picture?.();
    if (image) download(image, 'house.png');
  };
  return (
    <main id="stage" className={walking ? 'walking' : undefined}>
      <div id="view" ref={host} />
      <div className="float top">
        <div className="seg" role="group" aria-label="Compare">
          {shows.map(([k, t]) => (
            <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>
              {t}
            </button>
          ))}
        </div>
        <button aria-pressed={look.dims} onClick={() => setLook({ dims: !look.dims })}>
          Measurements
        </button>
        <button aria-pressed={look.setbacks} onClick={() => setLook({ setbacks: !look.setbacks })}>
          Building limits
        </button>
        <label className="sun">
          <span>Sun</span>
          <select aria-label="Month" value={look.month} onChange={(e) => setLook({ month: Number(e.target.value) })}>
            {MONTHS.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="range"
            min="5"
            max="21.5"
            step="0.25"
            aria-label="Time of day"
            aria-valuetext={clock}
            value={look.hour}
            onChange={(e) => setLook({ hour: Number(e.target.value) })}
          />
          <output>{clock}</output>
        </label>
        <button onClick={() => void save()}>Save picture</button>
      </div>
      {tab === 'build' && !walking && <Palette />}
      <div className="notes">
        {walking ? (
          <p className="hint">
            Walking. Click the view, then move the mouse to look. Arrow keys or WASD walk, Shift goes faster, E and Q go
            up and down. Esc releases the mouse.
          </p>
        ) : (
          <Hint />
        )}
        {guesses && !walking && !tool && (
          <p id="sample">
            <strong>Estimated for now:</strong> {guesses}
          </p>
        )}
      </div>
      <nav className="float bottom" aria-label="Camera views">
        {(Object.entries({ ...VIEWS, ...(plan.sunroom.show && ROOM_VIEWS) }) as [View, string][]).map(([k, t]) => (
          <button key={k} aria-pressed={!walking && view === k} onClick={() => lookFrom(k)}>
            {t}
          </button>
        ))}
        <button className="walk" aria-pressed={walking} onClick={() => (walking ? lookFrom('bird') : stage.walk?.())}>
          {walking ? 'Stop walking' : 'Walk around'}
        </button>
      </nav>
    </main>
  );
}

/** Things to add. Click one and then the house, or drag it onto the house. */
function Palette() {
  const tool = useStore((s) => s.tool),
    pressed = useRef(false);
  return (
    <div className="palette" role="group" aria-label="Add to the house">
      {(Object.keys(TOOLS) as ToolId[]).map((id) => (
        <button
          key={id}
          aria-pressed={tool?.id === id}
          onPointerDown={(e) => {
            pressed.current = e.pointerType === 'mouse' && e.button === 0 && tool?.id !== id;
            if (pressed.current) pickTool(id);
          }}
          onClick={(e) => {
            const already = pressed.current && e.detail > 0;
            pressed.current = false;
            if (!already) pickTool(tool?.id === id ? null : id);
          }}
        >
          {TOOL_ICONS[id]}
          <span>{TOOLS[id].name}</span>
        </button>
      ))}
    </div>
  );
}

function Hint() {
  const tool = useStore((s) => s.tool),
    hint = useStore((s) => s.hint);
  if (hint)
    return (
      <p className="hint bad" role="status">
        {hint}
      </p>
    );
  if (!tool) return null;
  return (
    <p className="hint" role="status">
      Click {tool.on.length === 2 ? 'a wall or the roof' : tool.on[0] === 'roof' ? 'the roof' : 'a wall'} to place it.
      Esc cancels.
    </p>
  );
}
