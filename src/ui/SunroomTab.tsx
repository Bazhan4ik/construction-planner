import type { RoomWall } from '../model/types.ts';
import { facing, limits } from '../model/rules.ts';
import { edit, useStore } from '../store.ts';
import { Check, Color, Grid, Length, Num, Pick, Slide, bind, useLength } from './fields.tsx';

export function SunroomTab() {
  const { plan, geo } = useStore(),
    sr = plan.sunroom,
    L = useLength(),
    max = limits(plan, geo);
  const f = bind(sr, (c, k) => edit((p) => c(p.sunroom), { merge: `sunroom.${k}` })),
    walls = bind(sr.walls, (c) => edit((p) => c(p.sunroom.walls))),
    door = bind(sr.door, (c, k) => edit((p) => c(p.sunroom.door), { merge: `sunroom.door.${k}` }));
  const side = (k: RoomWall) => `Wall ${facing(geo.walls[k].faces)}`,
    types = { glass: 'Glass', window: 'Solid with one window', solid: 'Solid' },
    slopes = [1, 2, 3, 4, 5, 6, 8, 10, 12];
  return (
    <>
      <h2>Size and position</h2>
      <Grid>
        <Slide label="Width, along the house" min={1.8288} max={Math.max(geo.frameLength, sr.width)} {...f('width')} />
        <Slide
          label="Depth, out from the house"
          min={1.8288}
          max={Math.max(7.3152, sr.projection)}
          {...f('projection')}
        />
        <Slide
          label="Distance from the left end of that wall, seen from outside"
          min={0}
          max={Math.max(geo.frameLength - sr.width, sr.offset, 0)}
          {...f('offset')}
        />
        <Pick
          label="Attached to"
          options={{ front: 'Front (street side)', back: 'Back', left: 'Left side', right: 'Right side' }}
          {...f('wall')}
        />
        <Pick
          label="Part of the house"
          options={plan.house.sections.map((s): [string, string] => [s.id, s.name])}
          {...f('section')}
        />
        <Slide label="Wall height" min={1.8288} max={3.6576} {...f('wallHeight')} />
        <Slide label="Floor height above the ground" min={0} max={1.8288} {...f('floorHeight')} />
      </Grid>
      <p className="callout after">
        {plan.property.measured ? 'At' : 'If the estimated lot is right, at'} this width and position, zoning allows a
        room up to <strong>{L(Math.floor(max.projection / 0.0254) * 0.0254)}</strong> deep.
      </p>
      <h2>Walls and door</h2>
      <Grid>
        <Pick wide label={side('outer')} options={types} {...walls('outer')} />
        <Pick wide label={side('left')} options={types} {...walls('left')} />
        <Pick wide label={side('right')} options={types} {...walls('right')} />
        <Slide label="Solid wall below the glass" min={0} max={1.2192} {...f('kneeWall')} />
        <Pick
          wide
          label="Door is in the"
          options={{
            outer: side('outer').toLowerCase(),
            left: side('left').toLowerCase(),
            right: side('right').toLowerCase(),
          }}
          {...door('wall')}
        />
        <Length label="Door from left end" {...door('offset')} />
        <Length label="Door width" min={0.6} {...door('width')} />
        <Check label="Railings on the steps" {...f('guards')} />
      </Grid>
      <h2>Roof</h2>
      <Grid>
        <Pick label="Shape" options={{ shed: 'Single slope', gable: 'Gable', flat: 'Nearly flat' }} {...f('roof')} />
        {sr.roof !== 'flat' && (
          <Pick
            label="Slope"
            options={[...slopes, ...(slopes.includes(sr.pitch) ? [] : [sr.pitch])].map((n): [number, string] => [
              n,
              `${n} in 12`,
            ])}
            {...f('pitch')}
          />
        )}
        <Pick
          label="Material"
          options={{ panel: 'Insulated panel', shingle: 'Shingles', glass: 'Glass', polycarbonate: 'Polycarbonate' }}
          {...f('roofMaterial')}
        />
        <Length label="Overhang" {...f('overhang')} />
        <Num label="Rated snow load (kPa)" max={20} {...f('roofRating')} />
      </Grid>
      <h2>Structure and finishes</h2>
      <Grid>
        <Pick
          label="Foundation"
          options={{
            piers: 'Concrete piers',
            helical: 'Helical piles',
            frostwall: 'Frost wall and slab',
            slab: 'Plain slab',
          }}
          {...f('foundation')}
        />
        <Length label="Foundation depth" {...f('foundationDepth')} />
        <Pick label="Frame" options={{ vinyl: 'Vinyl', aluminum: 'Aluminum', wood: 'Wood' }} {...f('frameMaterial')} />
        <Pick
          label="Flooring"
          options={{ vinylPlank: 'Vinyl plank', tile: 'Tile', wood: 'Wood', concrete: 'Concrete' }}
          {...f('floorMaterial')}
        />
        <Color label="Frame colour" {...f('frameColor')} />
        <Color label="Roof colour" {...f('roofColor')} />
        <Check label="Heated, for use in winter" {...f('heated')} />
        <Check label="Show furniture for scale" {...f('furniture')} />
      </Grid>
    </>
  );
}
