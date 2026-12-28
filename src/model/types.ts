// The plan, in metres. Lot coordinates: x runs from the left lot line (seen from the street) and z from the front lot line back.
// An offset along a wall is measured from the wall's left end, standing outside and facing it.

export type Units = 'imperial' | 'metric';
export type Wall = 'front' | 'back' | 'left' | 'right';
export type RoofKind = 'gable' | 'hip' | 'flat';
export type Unsure = 'unknown' | 'yes' | 'no';

/** A block of the house: the main house, an extension, a garage. */
export interface Section {
  id: string;
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  /** Floor up to the eaves. */
  wallHeight: number;
  roof: RoofKind;
  /** Which way a gable's ridge runs. */
  ridge: 'side' | 'front';
  /** Above the ground. */
  peak: number;
  /** Keep the peak as high as the main roof. */
  matchPeak: boolean;
  overhangFront: number;
  overhangBack: number;
  overhangLeft: number;
  overhangRight: number;
  garage: boolean;
  detached: boolean;
}

export type OpeningType = 'window' | 'patio' | 'door' | 'entry' | 'garage';
export type DoorGlass = 'none' | 'plain' | 'split' | 'leaded';
export interface Opening {
  section: string;
  wall: Wall;
  type: OpeningType;
  offset: number;
  /** Bottom edge above the main floor. */
  sill: number;
  width: number;
  height: number;
  bedroom: boolean;
  panes: number;
  glass: DoorGlass;
  /** Size of the door itself inside an `entry` unit. */
  leaf: number;
  leafHeight: number;
}

export interface Porch {
  name: string;
  section: string;
  wall: Wall;
  offset: number;
  width: number;
  depth: number;
  height: number;
  material: 'concrete' | 'wood';
  rails: boolean;
  railHeight: number;
  stepOffset: number;
  stepWidth: number;
  stepRun: number;
  stepRail: 'none' | 'left' | 'right' | 'both';
  sideWalls: boolean;
}

export type DetailType = 'skylight' | 'vent' | 'wallVent' | 'lamp' | 'number' | 'downspout' | 'meter' | 'peakCap';
/** Something fixed to the roof (x and z from the section's front left corner) or to a wall (offset, and height above the ground). */
export interface Detail {
  type: DetailType;
  section: string;
  wall: Wall;
  offset: number;
  height: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  top: number;
  run: number;
  text: string;
}

export interface House {
  floorHeight: number;
  foundationHeight: number;
  siding: 'lap' | 'brick' | 'board' | 'stucco';
  sidingColor: string;
  roofColor: string;
  trimColor: string;
  fasciaColor: string;
  doorColor: string;
  sections: Section[];
  openings: Opening[];
  porches: Porch[];
  details: Detail[];
}

/** The lists of things placed on the house, and what each one holds. */
export interface Items {
  openings: Opening;
  porches: Porch;
  details: Detail;
}
export type ItemList = keyof Items;
export type Item = Items[ItemList];
export const ITEM_LISTS = ['openings', 'porches', 'details'] as const;

export type Zone = 'R1' | 'R2' | 'R3' | 'R3A' | 'R4' | 'custom';
export interface Property {
  measured: boolean;
  lotWidth: number;
  lotDepth: number;
  zone: Zone;
  zoneConfirmed: boolean;
  custom: {
    coverage: number;
    roofArea: number;
    front: number;
    rear: number;
    interiorSide: number;
    exteriorSide: number;
    height: number;
  };
  cornerSide: 'none' | 'left' | 'right';
  /** Compass direction the front of the house faces, in degrees. */
  frontFaces: number;
  otherBuildings: number;
  regulatedArea: Unsure;
  heritage: Unsure;
  easement: Unsure;
  septic: Unsure;
  fence: boolean;
  driveway: { x: number; width: number };
}

export type RoomWall = 'outer' | 'left' | 'right';
export interface Sunroom {
  show: boolean;
  section: string;
  wall: Wall;
  offset: number;
  width: number;
  projection: number;
  wallHeight: number;
  roof: 'shed' | 'gable' | 'flat';
  pitch: number;
  overhang: number;
  floorHeight: number;
  kneeWall: number;
  walls: Record<RoomWall, 'glass' | 'window' | 'solid'>;
  door: { wall: RoomWall; offset: number; width: number };
  guards: boolean;
  heated: boolean;
  foundation: 'piers' | 'helical' | 'frostwall' | 'slab';
  foundationDepth: number;
  roofRating: number;
  frameMaterial: 'vinyl' | 'aluminum' | 'wood';
  frameColor: string;
  roofMaterial: 'panel' | 'shingle' | 'glass' | 'polycarbonate';
  roofColor: string;
  floorMaterial: 'vinylPlank' | 'tile' | 'wood' | 'concrete';
  furniture: boolean;
}

export interface CostItem {
  price?: number;
  qty?: number;
  product?: string;
}
export interface CustomCost {
  name: string;
  qty: number;
  unit: string;
  price: number;
}
export interface Costs {
  items: Record<string, CostItem>;
  custom: CustomCost[];
  labour: number;
  contingency: number;
  hst: number;
}

/** One version, opened for editing. */
export interface Plan {
  name: string;
  units: Units;
  property: Property;
  house: House;
  sunroom: Sunroom;
  costs: Costs;
}

export interface Work {
  qty: Record<string, number>;
  custom: CustomCost[];
  labour: number;
}
export interface Content {
  house: House;
  sunroom: Sunroom;
  work: Work;
}
export interface Version extends Content {
  id: string;
  name: string;
  made: string;
  /** Saved versions never change. Editing one starts the next. */
  kept: boolean;
}
/** Everything that's saved: the house as it is now, every version of the plan, and the facts they share. */
export interface Doc {
  name: string;
  units: Units;
  property: Property;
  house: House;
  sunroom: Sunroom;
  versions: Version[];
  prices: Record<string, CostItem>;
  contingency: number;
  hst: number;
  /** The open version's id, or `current`. */
  active: string;
}

export interface Rect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
