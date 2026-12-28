import { roofJoin } from '../model/geometry.ts';
import { type Front, type FrontKey, frontParts, readFront, writeFront } from '../model/front.ts';
import { edit, setTab, useStore } from '../store.ts';
import { GLASS } from './BuildTab.tsx';
import { Check, Color, Grid, Length, Pick, Slide, numbers, useLength } from './fields.tsx';

/** The front wall as a whole. Single windows and doors are changed in Build. */
export function FrontTab() {
  const { doc, plan } = useStore(),
    L = useLength(),
    front = readFront(plan)!,
    has = frontParts(plan)!,
    beside = (front.length - front.unitWidth) / 2;
  const f = <K extends FrontKey>(key: K) => ({
    value: front[key],
    onChange: (v: Front[K]) => edit((p) => writeFront(p, key, v), { merge: `front.${key}` }),
  });
  const join = roofJoin(plan.house, has.section, 'back'),
    higher = join?.hip ? has.section.peak - join.hip.peak : 0;
  return (
    <>
      {doc.active === 'front-1' && (
        <p className="callout spaced">
          You gave the 800 cm wall, the 175 cm door and the roof height. Everything else here is a starting guess, so
          change what you like.
        </p>
      )}
      <h2>Door</h2>
      <Grid>
        <Slide label="Whole door unit, with the glass" min={1.2} max={3} {...f('unitWidth')} />
        <Slide label="Height, with the glass on top" min={2.1} max={3} {...f('unitHeight')} />
        <Length label="Door itself, width" min={0.5} {...f('leaf')} />
        <Length label="Door itself, height" min={1.2} {...f('leafHeight')} />
        <Pick label="Window in the door" options={GLASS} {...f('glass')} />
        <Color
          label="Door colour"
          value={plan.house.doorColor}
          onChange={(v) =>
            edit(
              (p) => {
                p.house.doorColor = v;
              },
              { merge: 'house.doorColor' },
            )
          }
        />
      </Grid>
      <p className="note after">
        That leaves glass <strong>{L(front.side)}</strong> wide on each side and <strong>{L(front.top)}</strong> high on
        top.{has.centred && ' The door stays in the middle of the wall.'}
      </p>
      <h2>Windows beside the door</h2>
      {has.windows.length ? (
        <Grid>
          <Slide label="Width of each window" min={0.4} max={Math.max(0.5, beside - 0.3)} {...f('windowWidth')} />
          <Slide label="Height" min={0.4} max={2.2} {...f('windowHeight')} />
          <Slide
            label="Distance from the end of the wall"
            min={0}
            max={Math.max(0.1, beside - front.windowWidth)}
            {...f('windowEdge')}
          />
          <Slide label="Bottom above the floor" min={0} max={1.6} {...f('windowSill')} />
          <Pick label="Panes side by side" options={numbers(1, 2, 3)} {...f('panes')} />
        </Grid>
      ) : (
        <>
          <p className="note">
            The front doesn’t have two matching windows, one on each side. Change each window on its own in Build.
          </p>
          <div className="row">
            <button onClick={() => setTab('build')}>Open Build</button>
          </div>
        </>
      )}
      <h2>Wall and roof</h2>
      <Grid>
        <Length label="Wall length" min={2} {...f('length')} />
        <Length label="Out from the main house" min={0.5} {...f('depth')} />
        <Check label="Roof as high as the main roof" {...f('matchPeak')} />
        {!front.matchPeak && <Length label="Roof peak above ground" min={2} {...f('peak')} />}
        <Length label="Overhang at the sides" {...f('eaves')} />
        <Length label="Overhang at the front" {...f('lip')} />
      </Grid>
      {higher > 0.01 && (
        <p className="note after">
          This roof is <strong>{L(higher)}</strong> higher than the main roof, so its back slopes down to meet the main
          ridge.
        </p>
      )}
      {has.steps && (
        <>
          <h2>Front steps</h2>
          <Grid>
            <Length label="Landing width" min={0.5} {...f('landingWidth')} />
            <Length label="Landing depth" min={0.5} {...f('landingDepth')} />
            <Length label="Steps width" min={0.5} {...f('stepWidth')} />
            <Pick label="Material" options={{ concrete: 'Concrete', wood: 'Wood' }} {...f('material')} />
            <Pick
              label="Rail on the steps"
              options={{ none: 'None', left: 'Left', right: 'Right', both: 'Both sides' }}
              {...f('stepRail')}
            />
          </Grid>
        </>
      )}
    </>
  );
}
