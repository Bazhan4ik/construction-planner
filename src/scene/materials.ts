import * as THREE from 'three';
import type { Plan } from '../model/types.ts';
import { textures } from './textures.ts';

export type Materials = ReturnType<typeof materials>;
export function materials(plan: Plan) {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  const { house, sunroom } = plan;
  const floors = { vinylPlank: 'planks', wood: 'planks', tile: 'tile', concrete: 'concrete' } as const;
  return {
    siding: std({ color: house.sidingColor, map: (textures[house.siding] ?? textures.lap)() }),
    roof: std({ color: house.roofColor, map: textures.shingle(), roughness: 0.95 }),
    trim: std({ color: house.trimColor, roughness: 0.6 }),
    concrete: std({ color: '#c9c8c4', map: textures.concrete() }),
    pane: new THREE.MeshStandardMaterial({ color: '#31424c', roughness: 0.08, metalness: 0.6, envMapIntensity: 7 }),
    door: std({ color: house.doorColor, roughness: 0.55 }),
    fascia: std({ color: house.fasciaColor, roughness: 0.55 }),
    soffit: std({ color: house.fasciaColor, roughness: 0.8 }),
    foundation: std({ color: '#dddcd5', map: textures.concrete() }),
    porch: std({ color: '#8b9196', map: textures.concrete() }),
    cedar: std({ color: '#b27a48', roughness: 0.75 }),
    deck: std({ color: '#c79a6b', map: textures.planks() }),
    black: std({ color: '#1b1e20', roughness: 0.5 }),
    metal: std({ color: '#9aa1a6', roughness: 0.4, metalness: 0.5 }),
    skylight: std({ color: '#e3e8ea', roughness: 0.2 }),
    leaded: std({ color: '#d8c79b', roughness: 0.3 }),
    frame: std({
      color: sunroom.frameColor,
      roughness: sunroom.frameMaterial === 'aluminum' ? 0.35 : 0.6,
      metalness: sunroom.frameMaterial === 'aluminum' ? 0.4 : 0,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: '#d5e8ec',
      transparent: true,
      opacity: 0.2,
      roughness: 0.03,
      metalness: 0.1,
      envMapIntensity: 6,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    roofGlass: new THREE.MeshStandardMaterial({
      color: sunroom.roofMaterial === 'polycarbonate' ? '#e8eef0' : '#cfe3e8',
      transparent: true,
      opacity: sunroom.roofMaterial === 'polycarbonate' ? 0.6 : 0.25,
      roughness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    srRoof: std({
      color: sunroom.roofColor,
      map: sunroom.roofMaterial === 'shingle' ? textures.shingle() : null,
      roughness: 0.6,
    }),
    floor: std({
      color: sunroom.floorMaterial === 'wood' ? '#c58f5c' : '#ffffff',
      map: textures[floors[sunroom.floorMaterial] ?? 'planks'](),
      roughness: 0.6,
    }),
    wood: std({ color: '#b08a62', map: textures.planks() }),
    dark: std({ color: '#33383c' }),
    cloth: std({ color: '#6d8791' }),
    cushion: std({ color: '#d9a441' }),
    leaf: std({ color: '#4f7a45' }),
    pot: std({ color: '#c96f4a' }),
  };
}
