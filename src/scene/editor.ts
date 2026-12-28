import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { Detail, Item, ItemList, Plan, Porch, Wall } from '../model/types.ts';
import { type Geo, onRoof, roofTop, topRoof, wallFrame } from '../model/geometry.ts';
import {
  type Guide,
  type RoofSize,
  type Spot,
  gaps,
  hasSteps,
  isFixed,
  placeAt,
  problem,
  spotOf,
  wallBox,
  wallTop,
} from '../model/placement.ts';
import { FT, formatLength } from '../model/units.ts';
import { buildItem } from './items.ts';
import type { Materials } from './materials.ts';
import { disposeGroup } from './shapes.ts';

/** Something on the house, by its place in its list, or one of the house's parts. */
export type Selection = { kind: 'item'; list: ItemList; i: number } | { kind: 'part'; id: string };
/** The thing being added, before it has a place. On the roof its `width` and `depth` are its real size. */
export interface Tool {
  id: string;
  name: string;
  list: ItemList;
  item: Item;
  on: ('wall' | 'roof')[];
}
export interface Editing {
  on: boolean;
  tool: Tool | null;
  selection: Selection | null;
}
export interface EditorEvents {
  select(s: Selection | null): void;
  place(list: ItemList, item: Item): void;
  move(list: ItemList, i: number, item: Item): void;
  /** Something to say beside the pointer's work, such as why a spot doesn't fit. */
  hint(text: string | null): void;
  openSunroom(): void;
}
interface Context {
  host: HTMLElement;
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  orbit: OrbitControls;
  label(text: string, pos: THREE.Vector3, bad?: boolean): THREE.Sprite;
  strip(
    a: THREE.Vector3,
    b: THREE.Vector3,
    color: string,
    width?: number,
    y?: number,
    through?: boolean,
  ): THREE.Object3D;
  world(x: number, z: number, y: number): THREE.Vector3;
  readonly plan: Plan;
  readonly geo: Geo;
  readonly materials: Materials;
  readonly house: THREE.Group | null;
  readonly ghost: THREE.Group | null;
  readonly sunroom: THREE.Group | null;
  readonly walking: boolean;
  redraw(): void;
}

const BLUE = '#1d7fe0',
  RED = '#d8372b',
  GUIDE = '#e0218a',
  CLICK = 5; // a pointer that moves less than this many pixels is a click

/** Adding, picking and moving things with the mouse. It shows previews here and reports what was done; the plan itself changes elsewhere. */
export function createEditor(ctx: Context, on: EditorEvents, signal: AbortSignal) {
  const layer = new THREE.Group(),
    ray = new THREE.Raycaster(),
    { canvas, orbit } = ctx;
  let state: Editing = { on: false, tool: null, selection: null };
  let down: { x: number; y: number; onCanvas: boolean; moved: boolean } | null = null;
  let drag: {
    list: ItemList;
    i: number;
    item: Item;
    from: Spot | null;
    start: Spot;
    next: Item | null;
    why: string | null;
  } | null = null;
  let hover: Selection | null = null,
    preview: { list: ItemList; item: Item; why: string | null } | null = null,
    frame = 0,
    lastEvent: PointerEvent | null = null;
  const active = () => state.on && !ctx.walking && Boolean(ctx.house);

  // ---- What's under the pointer ----
  function cast(e: PointerEvent, what: THREE.Object3D[]) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2),
      ctx.camera,
    );
    for (const o of what) o.updateMatrixWorld();
    return ray.intersectObjects(what, true);
  }
  const lotPoint = (p: THREE.Vector3) => ({
    x: p.x + ctx.plan.property.lotWidth / 2,
    z: ctx.plan.property.lotDepth / 2 - p.z,
  });
  /** The outside wall or roof under the pointer. */
  function surface(e: PointerEvent): Spot | null {
    for (const h of cast(e, [ctx.house!])) {
      const { part, surface: kind } = h.object.userData,
        n = h.face?.normal;
      if (!kind || !n) continue;
      const { x, z } = lotPoint(h.point);
      if (kind === 'roof') {
        if (n.y > 0.05) return { on: 'roof', x, z };
        continue;
      }
      if (Math.abs(n.y) > 0.5) continue;
      const wall: Wall = Math.abs(n.z) > Math.abs(n.x) ? (n.z > 0 ? 'front' : 'back') : n.x < 0 ? 'left' : 'right',
        s = ctx.plan.house.sections.find((q) => q.id === part)!,
        f = wallFrame(s, wall);
      return {
        on: 'wall',
        section: part,
        wall,
        u: (x - f.origin[0]) * f.along[0] + (z - f.origin[1]) * f.along[1],
        y: h.point.y,
      };
    }
    return null;
  }
  function pick(e: PointerEvent): Selection | 'sunroom' | null {
    for (const h of cast(e, [ctx.house!, ...(ctx.sunroom ? [ctx.sunroom] : [])])) {
      let part: string | null = null;
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) {
        if (o.userData.replaced) {
          part = null;
          break;
        }
        if (o === ctx.sunroom) return 'sunroom';
        if (o.userData.item) return { kind: 'item', ...(o.userData.item as { list: ItemList; i: number }) };
        part ??= o.userData.part ?? null;
      }
      if (part) return { kind: 'part', id: part };
    }
    return null;
  }

  // ---- Drawing on top of the model ----
  const at = (section: string, wall: Wall, u: number, y: number, out = 0.09) => {
    const f = wallFrame(
      ctx.plan.house.sections.find((s) => s.id === section)!,
      wall,
    );
    return ctx.world(f.origin[0] + f.along[0] * u + f.out[0] * out, f.origin[1] + f.along[1] * u + f.out[1] * out, y);
  };
  function lines(points: THREE.Vector3[], color: string, width = 2.5, dashed = false, through = true) {
    const g = new LineSegmentsGeometry();
    g.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
    const m = new LineSegments2(
      g,
      new LineMaterial({
        color,
        linewidth: width,
        depthTest: !through,
        transparent: true,
        polygonOffset: !through,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
        dashed,
        dashSize: 0.12,
        gapSize: 0.08,
        toneMapped: false,
        fog: false,
      }),
    );
    if (dashed) m.computeLineDistances();
    m.renderOrder = 8;
    m.userData.ownMaterial = true;
    return m;
  }
  const loop = (p: THREE.Vector3[]) => p.flatMap((a, i) => [a, p[(i + 1) % p.length]]);
  /** Things drawn on a wall hide when that wall faces away. */
  const facing = <T extends THREE.Object3D>(o: T, item: Item) => {
    const f = wallFrame(
      ctx.plan.house.sections.find((s) => s.id === item.section)!,
      item.wall,
    );
    o.userData.face = {
      at: at(item.section, item.wall, f.length / 2, 1),
      out: new THREE.Vector3(f.out[0], 0, -f.out[1]),
    };
    return o;
  };
  const roofY = (x: number, z: number, section: string) => {
    const { house } = ctx.plan,
      s = house.sections.find((q) => q.id === section)!,
      y = s.detached ? roofTop(house, s)(x, z) : topRoof(house, x, z).y;
    return Number.isFinite(y) ? y : 3;
  };
  const isRoofItem = (list: ItemList, item: Item) => list === 'details' && onRoof(item as Detail);

  function outline(list: ItemList, item: Item, color: string) {
    const { house } = ctx.plan;
    if (isFixed(item)) return;
    if (isRoofItem(list, item)) {
      const d = item as Detail,
        s = house.sections.find((q) => q.id === d.section)!,
        [x0, x1, z0, z1] = [s.x + d.x - 0.03, s.x + d.x + d.width + 0.03, s.z + d.z - 0.03, s.z + d.z + d.depth + 0.03];
      layer.add(
        lines(
          loop(
            (
              [
                [x0, z0],
                [x1, z0],
                [x1, z1],
                [x0, z1],
              ] as const
            ).map(([x, z]) => ctx.world(x, z, roofY(x, z, d.section) + 0.14)),
          ),
          color,
        ),
      );
    } else if (list === 'porches') {
      const p = item as Porch,
        out = (u: number, v: number) => at(p.section, p.wall, u, p.height + 0.02, v);
      layer.add(
        lines(
          loop([
            out(p.offset, 0.02),
            out(p.offset + p.width, 0.02),
            out(p.offset + p.width, p.depth),
            out(p.offset, p.depth),
          ]),
          color,
        ),
      );
    } else {
      const b = wallBox(house, list, item),
        m = list === 'openings' ? 0.08 : 0.03,
        y0 = Math.max(0.02, b.y0 - m);
      layer.add(
        facing(
          lines(
            loop([
              at(item.section, item.wall, b.u0 - m, y0),
              at(item.section, item.wall, b.u1 + m, y0),
              at(item.section, item.wall, b.u1 + m, b.y1 + m),
              at(item.section, item.wall, b.u0 - m, b.y1 + m),
            ]),
            color,
          ),
          item,
        ),
      );
    }
  }
  function outlinePart(id: string, color: string) {
    const points: THREE.Vector3[] = [];
    ctx.house!.children.forEach((m) => {
      if (m.userData.part !== id || !m.userData.surface) return;
      const e = new THREE.EdgesGeometry((m as THREE.Mesh).geometry, 25),
        p = e.attributes.position;
      for (let i = 0; i < p.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(p, i));
      e.dispose();
    });
    if (points.length) layer.add(lines(points, color, 3, false, false)); // hidden edges stay hidden, or a whole part turns into a tangle
  }
  function distances(list: ItemList, item: Item, skip: number) {
    const { house, units } = ctx.plan;
    for (const g of gaps(house, list, item, skip)) {
      const [a, b] =
        g.on === 'wall'
          ? [g.from, g.to].map(([u, y]) => at(item.section, item.wall, u, y, 0.12))
          : [g.from, g.to].map(([x, z]) => ctx.world(x, z, roofY(x, z, item.section) + 0.16));
      const parts = [
        lines([a, b], '#14263a', 2),
        ctx.label(formatLength(g.length, units), a.clone().add(b).multiplyScalar(0.5)),
      ];
      for (const p of parts) layer.add(g.on === 'wall' ? facing(p, item) : p);
    }
  }
  function drawGuides(guides: Guide[], item: Item) {
    const { house } = ctx.plan;
    for (const g of guides) {
      const s = house.sections.find((q) => q.id === item.section)!;
      if (g.on === 'wall') {
        const f = wallFrame(s, g.wall);
        layer.add(
          facing(
            g.u !== undefined
              ? lines(
                  [at(g.section, g.wall, g.u, 0), at(g.section, g.wall, g.u, wallTop(house, s, g.wall, g.u))],
                  GUIDE,
                  1.5,
                  true,
                )
              : lines([at(g.section, g.wall, 0, g.y!), at(g.section, g.wall, f.length, g.y!)], GUIDE, 1.5, true),
            item,
          ),
        );
      } else {
        const n = 16,
          along = Array.from({ length: n + 1 }, (_, i) => {
            const x = g.x ?? s.x + (s.width * i) / n,
              z = g.z ?? s.z + (s.depth * i) / n;
            return ctx.world(x, z, roofY(x, z, item.section) + 0.05);
          });
        layer.add(
          lines(
            along.slice(1).flatMap((p, i) => [along[i], p]),
            GUIDE,
            1.5,
          ),
        );
      }
    }
  }
  function clear() {
    for (const o of [...layer.children]) disposeGroup(o);
  }
  /** Hide the real one while a preview of it is being dragged. */
  function hideOriginal() {
    for (const g of [ctx.house, ctx.ghost])
      for (const o of g?.children ?? [])
        if (o.userData.item && !o.userData.replaced)
          o.visible = !(drag?.next && o.userData.item.list === drag.list && o.userData.item.i === drag.i);
  }
  let guides: Guide[] = [];
  function draw() {
    clear();
    hideOriginal();
    ctx.redraw();
    if (!active()) return;
    const { house } = ctx.plan,
      shown = preview ?? (drag?.next ? { list: drag.list, item: drag.next, why: drag.why } : null);
    if (shown) {
      const { list, item, why } = shown,
        g = buildItem(ctx.plan, ctx.materials, list, item, {
          step: list === 'openings' && !hasSteps(house, item as never),
        });
      if (why) {
        const red = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.55, depthWrite: false });
        g.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = red;
        });
        g.userData.materials = [red];
      }
      layer.add(g);
      outline(list, item, why ? RED : BLUE);
      if (!why) drawGuides(guides, item);
      distances(list, item, drag?.i ?? -1);
      return;
    }
    const sel = state.selection;
    if (sel?.kind === 'item' && house[sel.list][sel.i]) {
      const item = house[sel.list][sel.i];
      outline(sel.list, item, BLUE);
      distances(sel.list, item, sel.i);
    }
    if (sel?.kind === 'part') outlinePart(sel.id, BLUE);
    if (
      hover?.kind === 'item' &&
      !(sel?.kind === 'item' && sel.list === hover.list && sel.i === hover.i) &&
      house[hover.list][hover.i]
    )
      outline(hover.list, house[hover.list][hover.i], '#7db4ee');
  }

  // ---- Pointer ----
  /** About ten pixels, in metres on the model. Holding Alt turns lining up off. */
  const reach = (e: PointerEvent) =>
    e.altKey
      ? 0
      : Math.min(
          0.25,
          ((ctx.camera.position.distanceTo(orbit.target) * 2 * Math.tan((ctx.camera.fov * Math.PI) / 360)) /
            canvas.clientHeight) *
            10,
        );
  const grid = () => (ctx.plan.units === 'metric' ? 0.01 : FT / 24);
  const realSize = (t: Tool): RoofSize | undefined =>
    t.on.includes('roof') && t.list === 'details'
      ? { across: (t.item as Detail).width, up: (t.item as Detail).depth }
      : undefined;

  function tryTool(e: PointerEvent) {
    const tool = state.tool!,
      spot = surface(e);
    preview = null;
    guides = [];
    if (!spot) return on.hint(null);
    if (!tool.on.includes(spot.on))
      return on.hint(
        spot.on === 'roof'
          ? `${tool.name}: this goes on a wall, not on the roof.`
          : `${tool.name}: this goes on the roof, not on a wall.`,
      );
    const got = placeAt(ctx.plan.house, tool.list, tool.item, spot, {
      snap: reach(e),
      grid: grid(),
      size: realSize(tool),
    });
    if (!got) return on.hint(null);
    const why = problem(ctx.plan.house, tool.list, got.item);
    preview = { list: tool.list, item: got.item, why };
    guides = got.guides;
    on.hint(why);
  }
  function tryDrag(e: PointerEvent) {
    const spot = surface(e);
    if (!drag || !spot) return;
    // Keep hold of it where it was grabbed, for as long as it stays on the same wall or roof.
    const { from, start } = drag;
    let to = spot;
    if (
      from?.on === 'wall' &&
      start.on === 'wall' &&
      spot.on === 'wall' &&
      spot.section === start.section &&
      spot.wall === start.wall
    )
      to = { ...spot, u: spot.u + start.u - from.u, y: spot.y + start.y - from.y };
    if (from?.on === 'roof' && start.on === 'roof' && spot.on === 'roof')
      to = { on: 'roof', x: spot.x + start.x - from.x, z: spot.z + start.z - from.z };
    const got = placeAt(ctx.plan.house, drag.list, drag.item, to, { skip: drag.i, snap: reach(e), grid: grid() });
    if (!got) return;
    drag.next = got.item;
    drag.why = problem(ctx.plan.house, drag.list, got.item, drag.i);
    guides = got.guides;
    on.hint(drag.why);
  }
  const cursor = (c: string) => {
    canvas.style.cursor = c;
  };
  function moved() {
    frame = 0;
    const e = lastEvent;
    if (!e || !active()) return;
    if (drag) {
      cursor('grabbing');
      tryDrag(e);
      return draw();
    }
    const over = e.target === canvas;
    if (state.tool) {
      cursor('crosshair');
      if (over && !(down?.onCanvas && down.moved)) {
        tryTool(e);
        draw();
      } else if (preview) {
        preview = null;
        draw();
      }
      return;
    }
    if (down) return;
    const was = JSON.stringify(hover),
      hit = over ? pick(e) : null;
    hover = hit === 'sunroom' ? null : hit;
    const sel = state.selection,
      own = hover?.kind === 'item' && sel?.kind === 'item' && sel.list === hover.list && sel.i === hover.i;
    cursor(
      own && !isFixed(ctx.plan.house[hover!.kind === 'item' ? hover!.list : 'openings'][(hover as { i: number }).i])
        ? 'grab'
        : hit
          ? 'pointer'
          : '',
    );
    if (JSON.stringify(hover) !== was) draw();
  }
  // Listening on the way down to the canvas lets this take hold of an item before the camera controls start turning the view.
  ctx.host.addEventListener(
    'pointerdown',
    (e) => {
      down = { x: e.clientX, y: e.clientY, onCanvas: e.target === canvas, moved: false };
      if (!active() || e.button !== 0 || e.target !== canvas || state.tool) return;
      const hit = pick(e),
        sel = state.selection;
      if (hit === 'sunroom' || hit?.kind !== 'item' || sel?.kind !== 'item' || hit.list !== sel.list || hit.i !== sel.i)
        return;
      const item = ctx.plan.house[hit.list][hit.i];
      if (isFixed(item)) return;
      orbit.enabled = false;
      drag = {
        list: hit.list,
        i: hit.i,
        item,
        from: surface(e),
        start: spotOf(ctx.plan.house, hit.list, item),
        next: null,
        why: null,
      };
    },
    { capture: true, signal },
  );
  addEventListener(
    'pointerdown',
    (e) => {
      if (!ctx.host.contains(e.target as Node)) down = { x: e.clientX, y: e.clientY, onCanvas: false, moved: false };
    },
    { capture: true, signal },
  );
  addEventListener(
    'pointermove',
    (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK) down.moved = true;
      if (!active() || (drag && !down?.moved)) return;
      lastEvent = e;
      if (!frame) frame = requestAnimationFrame(moved);
    },
    { signal },
  );
  function endDrag() {
    const d = drag;
    drag = null;
    guides = [];
    orbit.enabled = !ctx.walking;
    cursor('');
    on.hint(null);
    return d;
  }
  addEventListener(
    'pointerup',
    (e) => {
      const press = down;
      down = null;
      if (!active() || e.button !== 0) {
        if (drag) {
          endDrag();
          draw();
        }
        return;
      }
      if (frame) {
        cancelAnimationFrame(frame);
        lastEvent = e;
        moved();
      }
      if (drag) {
        const d = endDrag()!;
        if (d.next && !d.why) return on.move(d.list, d.i, d.next); // redrawn once the plan has changed
        if (d.next && d.why) on.hint(`${d.why} It’s back where it was.`);
        return draw();
      }
      if (e.target !== canvas || !press) return;
      // A click places or picks. Dragging something off the list and letting go over the house places it too.
      if (state.tool) {
        if (press.onCanvas && press.moved) return;
        tryTool(e);
        const p = preview;
        if (p && !p.why) {
          preview = null;
          on.place(p.list, p.item);
        } else draw();
        return;
      }
      if (press.moved || !press.onCanvas) return;
      const hit = pick(e);
      if (hit === 'sunroom') on.openSunroom();
      else on.select(hit);
    },
    { signal },
  );
  addEventListener(
    'pointercancel',
    () => {
      down = null;
      if (drag) {
        endDrag();
        draw();
      }
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerleave',
    () => {
      if (preview && !down) {
        preview = null;
        on.hint(null);
        draw();
      }
    },
    { signal },
  );

  return {
    layer,
    set(next: Editing) {
      if (next.tool !== state.tool) {
        preview = null;
        on.hint(null);
      }
      state = next;
      hover = null;
      if (!active()) cursor('');
      else if (state.tool) cursor('crosshair');
      draw();
    },
    /** The model was rebuilt, or the view changed between walking and looking. */
    refresh() {
      hover = null;
      preview = null;
      draw();
    },
    cancelDrag() {
      if (!drag) return false;
      endDrag();
      draw();
      return true;
    },
  };
}
