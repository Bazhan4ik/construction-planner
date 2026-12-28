import { useRef } from 'react';
import { edit, importDoc, toast, useStore } from '../store.ts';
import { download } from './download.ts';
import { Check, Grid, Length, Num, Pick, bind } from './fields.tsx';

const UNSURE = { unknown: 'Not sure yet', no: 'No', yes: 'Yes' };

export function LotTab() {
  const { plan, doc } = useStore(),
    lot = plan.property,
    file = useRef<HTMLInputElement>(null);
  const f = bind(lot, (c, k) => edit((p) => c(p.property), { merge: `lot.${k}` })),
    own = bind(lot.custom, (c, k) => edit((p) => c(p.property.custom), { merge: `zone.${k}` })),
    drive = bind(lot.driveway, (c, k) => edit((p) => c(p.property.driveway), { merge: `drive.${k}` }));
  const open = async (chosen?: File) => {
    if (!chosen) return;
    try {
      const data = JSON.parse(await chosen.text());
      if (!data?.house) throw new Error('not a plan');
      importDoc(data);
    } catch {
      toast('That file isn’t a house plan. Choose a file you exported from here.');
    }
  };
  return (
    <>
      <p className="callout spaced">
        The lot is the same in every version. “Left” and “right” mean as seen from the street.
      </p>
      <h2>Size and position</h2>
      <Grid>
        <Length label="Lot width" min={3} {...f('lotWidth')} />
        <Length label="Lot depth" min={3} {...f('lotDepth')} />
        <Check label="These lot sizes are measured, not estimated" {...f('measured')} />
        <Pick
          label="Front of the house faces"
          options={['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'].map(
            (t, i): [number, string] => [i * 45, t],
          )}
          {...f('frontFaces')}
        />
        <Num label="Sheds and other buildings (m²)" {...f('otherBuildings')} />
        <Length label="Driveway from left" {...drive('x')} />
        <Length label="Driveway width" {...drive('width')} />
        <Check label="Show backyard fence" {...f('fence')} />
      </Grid>
      <h2>Zone</h2>
      <Grid>
        <Pick
          label="Zone"
          options={{ R1: 'R1', R2: 'R2', R3: 'R3', R3A: 'R3A', R4: 'R4', custom: 'Special zone' }}
          {...f('zone')}
        />
        <Pick
          label="Corner lot?"
          options={{ none: 'No', left: 'Street on the left', right: 'Street on the right' }}
          {...f('cornerSide')}
        />
        {lot.zone === 'custom' && (
          <>
            <Num label="Max lot coverage (%)" {...own('coverage')} />
            <Num label="Max roof area (%)" {...own('roofArea')} />
            <Length label="Min rear yard" {...own('rear')} />
            <Length label="Min front yard" {...own('front')} />
            <Length label="Min interior side" {...own('interiorSide')} />
            <Length label="Min street side" {...own('exteriorSide')} />
            <Length label="Max height" {...own('height')} />
          </>
        )}
        <Check label="I checked the zone on the city map" {...f('zoneConfirmed')} />
      </Grid>
      <h2>Special conditions</h2>
      <Grid>
        <Pick label="Near a creek, ravine or floodplain?" options={UNSURE} {...f('regulatedArea')} />
        <Pick label="Heritage property?" options={UNSURE} {...f('heritage')} />
        <Pick label="Easement on the lot?" options={UNSURE} {...f('easement')} />
        <Pick label="Septic system?" options={UNSURE} {...f('septic')} />
      </Grid>
      <h2>Measurements</h2>
      <Grid>
        <Pick
          label="Show measurements in"
          value={plan.units}
          onChange={(v) =>
            edit((p) => {
              p.units = v;
            })
          }
          options={{ metric: 'Metres', imperial: 'Feet and inches' }}
        />
      </Grid>
      <p className="note after">Type sizes any way you like: 365 cm, 3.65 m or 12&apos; 6&quot;.</p>
      <h2>Plan file</h2>
      <p className="note">Changes save by themselves. An exported file holds every version, to share or keep.</p>
      <div className="row">
        <button
          onClick={() =>
            download(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }), 'house-plan.json')
          }
        >
          Export plan
        </button>
        <button onClick={() => file.current?.click()}>Import plan</button>
      </div>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void open(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}
