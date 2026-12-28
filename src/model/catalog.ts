import type { Detail, DetailType, House, Item, ItemList, Opening, OpeningType, Porch, Wall } from './types.ts';
import { DETAIL, OPENING, PORCH } from './plan.ts';

// Everything that can be added to the house by hand.

export type ToolId =
  'window' | 'door' | 'entry' | 'patio' | 'garage' | 'skylight' | 'vent' | 'lamp' | 'downspout' | 'steps';
export interface ToolKind {
  name: string;
  list: ItemList;
  on: ('wall' | 'roof')[];
  make: (house: House) => Item;
}

const opening = (o: Partial<Opening>): Opening => ({ ...OPENING, ...o });
const detail = (d: Partial<Detail>): Detail => ({ ...DETAIL, ...d });

/** Sizes are common ones to start from. On the roof, `depth` is the size up the slope until it's placed. */
export const TOOLS: Record<ToolId, ToolKind> = {
  window: {
    name: 'Window',
    list: 'openings',
    on: ['wall'],
    make: () => opening({ type: 'window', width: 1, height: 1.2, sill: 0.9 }),
  },
  door: {
    name: 'Door',
    list: 'openings',
    on: ['wall'],
    make: () => opening({ type: 'door', width: 0.86, height: 2.08, sill: 0, panes: 1 }),
  },
  entry: {
    name: 'Door with side glass',
    list: 'openings',
    on: ['wall'],
    make: () => opening({ type: 'entry', width: 1.75, height: 2.2, sill: 0, panes: 1, glass: 'none' }),
  },
  patio: {
    name: 'Patio door',
    list: 'openings',
    on: ['wall'],
    make: () => opening({ type: 'patio', width: 1.8, height: 2.05, sill: 0 }),
  },
  garage: {
    name: 'Garage door',
    list: 'openings',
    on: ['wall'],
    make: (h) => opening({ type: 'garage', width: 2.44, height: 2.13, sill: 0.05 - h.floorHeight, panes: 1 }),
  },
  skylight: {
    name: 'Skylight',
    list: 'details',
    on: ['roof'],
    make: () => detail({ type: 'skylight', width: 0.6, depth: 1.2 }),
  },
  vent: {
    name: 'Vent',
    list: 'details',
    on: ['roof', 'wall'],
    make: (h) => detail({ type: 'vent', width: 0.3, depth: 0.3, height: h.floorHeight + 0.6 }),
  },
  lamp: {
    name: 'Outside light',
    list: 'details',
    on: ['wall'],
    make: (h) => detail({ type: 'lamp', height: h.floorHeight + 1.9 }),
  },
  downspout: {
    name: 'Downspout',
    list: 'details',
    on: ['wall'],
    make: (h) => detail({ type: 'downspout', top: h.floorHeight + 2.3 }),
  },
  steps: {
    name: 'Steps',
    list: 'porches',
    on: ['wall'],
    make: (h): Porch => ({
      ...PORCH,
      name: 'Steps',
      width: 1.5,
      depth: 1.2,
      height: Math.max(0.1, h.floorHeight - 0.02),
      material: 'wood',
      stepOffset: 0.2,
      stepWidth: 1.1,
      stepRail: 'right',
    }),
  },
};

export const WALL_NAMES: Record<Wall, string> = { front: 'front', back: 'back', left: 'left', right: 'right' };
export const OPENING_NAMES: Record<OpeningType, string> = {
  window: 'Window',
  patio: 'Patio door',
  door: 'Door',
  entry: 'Door with side glass',
  garage: 'Garage door',
};
export const DETAIL_NAMES: Record<DetailType, string> = {
  skylight: 'Skylight',
  vent: 'Roof vent',
  wallVent: 'Wall vent',
  lamp: 'Outside light',
  number: 'House number',
  downspout: 'Downspout',
  meter: 'Power meter',
  peakCap: 'Dark patch under the peak',
};
export const nameOf = (list: ItemList, o: Item) =>
  list === 'openings'
    ? OPENING_NAMES[(o as Opening).type]
    : list === 'porches'
      ? (o as Porch).name
      : DETAIL_NAMES[(o as Detail).type];
/** Where it is, in a few words: "front wall", or "main house roof". */
export function whereIs(house: House, list: ItemList, o: Item) {
  const s = house.sections.find((q) => q.id === o.section)!,
    roof = list === 'details' && ['skylight', 'vent', 'peakCap'].includes((o as Detail).type);
  const alone = house.sections.filter((q) => q.detached === s.detached).length === 1 && !s.detached;
  return roof ? `${s.name}, roof` : `${alone ? '' : `${s.name}, `}${WALL_NAMES[o.wall]} wall`;
}
