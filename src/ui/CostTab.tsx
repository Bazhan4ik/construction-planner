import type { CostItem } from '../model/types.ts';
import { ALTERATION_FEE, type Estimate } from '../model/costs.ts';
import { money } from '../model/units.ts';
import { edit, isCurrent, useStore } from '../store.ts';
import { Grid, Num, Typed, bind, readNumber } from './fields.tsx';

const setItem = (id: string, change: CostItem, clear?: keyof CostItem) =>
  edit(
    (p) => {
      const item = (p.costs.items[id] = { ...p.costs.items[id], ...change });
      if (clear) delete item[clear];
    },
    { merge: `cost.${id}.${Object.keys(change)[0] ?? clear}` },
  );
/** An empty box is fine for a price that isn't known yet. */
const optional = (text: string): number | undefined | { error: string } =>
  text.trim() === '' ? undefined : readNumber()(text);

export function CostTab() {
  const { plan, doc, cost: c } = useStore(),
    costs = bind(plan.costs, (change, k) => edit((p) => change(p.costs), { merge: `costs.${k}` }));
  if (!c.count && !c.custom.length)
    return (
      <p className="callout spaced">
        {isCurrent(doc)
          ? 'This is the house as it is now, so there is nothing to buy. Open a version to see its materials.'
          : 'This version doesn’t change anything yet, so there is nothing to buy.'}
      </p>
    );
  const all = c.priced === c.count,
    groups = [...new Set(c.lines.map((l) => l.group))];
  const sums: [string, number][] = [
    ['Materials', c.materials],
    ['Labour', c.labour],
    [`Cushion, ${plan.costs.contingency}%`, c.contingency],
    [`HST, ${plan.costs.hst}%`, c.hst],
    ['Building permit', c.permit],
    [all ? 'Estimated total' : 'Total so far', c.total],
  ];
  return (
    <>
      <div className="total">
        <span>{c.started && all ? 'Estimated total' : 'Total so far'}</span>
        <strong>{c.started ? money(c.total) : '—'}</strong>
      </div>
      <p className="note">
        {c.priced} of {c.count} materials have a price.{!all && ' Enter the rest to get a full estimate.'} Quantities
        update as the design changes. Prices are shared by every version.
      </p>
      {groups.map((g) => (
        <div key={g}>
          <h2>{g}</h2>
          <table>
            <thead>
              <tr>
                <th>Material</th>
                <th className="num">Quantity</th>
                <th className="num">Price each</th>
              </tr>
            </thead>
            <tbody>
              {c.lines
                .filter((l) => l.group === g)
                .map((l) => (
                  <CostRow key={l.id} line={l} />
                ))}
            </tbody>
          </table>
        </div>
      ))}
      <h2>Anything else</h2>
      {c.custom.length > 0 && (
        <table>
          <tbody>
            {c.custom.map((x, i) => {
              const f = bind(plan.costs.custom[i], (change, k) =>
                edit((p) => change(p.costs.custom[i]), { merge: `custom.${i}.${k}` }),
              );
              return (
                <tr key={i}>
                  <td>
                    <Typed
                      placeholder="Item"
                      aria-label="Item name"
                      shown={x.name}
                      read={(t) => t}
                      selectAll={false}
                      onChange={f('name').onChange}
                    />
                    <button
                      className="reset quiet"
                      onClick={() =>
                        edit(
                          (p) => {
                            p.costs.custom.splice(i, 1);
                          },
                          { message: 'Removed.' },
                        )
                      }
                    >
                      Remove
                    </button>
                  </td>
                  <td className="num">
                    <Typed
                      className="n"
                      inputMode="decimal"
                      aria-label="Quantity"
                      shown={String(x.qty)}
                      read={readNumber()}
                      onChange={f('qty').onChange}
                    />
                  </td>
                  <td className="num">
                    <Typed
                      className="n"
                      inputMode="decimal"
                      aria-label="Price each"
                      shown={String(x.price)}
                      read={readNumber()}
                      onChange={f('price').onChange}
                    />
                    <small>{money(x.total)}</small>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="row">
        <button
          onClick={() =>
            edit((p) => {
              p.costs.custom.push({ name: '', qty: 1, unit: 'each', price: 0 });
            })
          }
        >
          Add an item
        </button>
      </div>
      <h2>Labour and extras</h2>
      <Grid>
        <Num label="Labour ($)" {...costs('labour')} />
        <Num label="Cushion for surprises (%)" max={100} {...costs('contingency')} />
        <Num label="HST (%)" max={30} {...costs('hst')} />
      </Grid>
      <h2>Summary</h2>
      <table className="sums">
        <tbody>
          {sums.map(([a, b]) => (
            <tr key={a}>
              <td>{a}</td>
              <td>{money(b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note after">
        {c.permit === ALTERATION_FEE
          ? 'Permit fee: $0.90 per sq ft for an alteration, $200 minimum'
          : 'Permit fee: $1.00 per sq ft, $500 minimum'}
        , from the city’s 2016 by-law. The by-law lets the city raise rates each April, so confirm the current fee at
        519-633-2560. A minor variance or other approvals cost extra.
      </p>
    </>
  );
}

function CostRow({ line: l }: { line: Estimate['lines'][number] }) {
  const qty = (n: number) => n.toLocaleString('en-CA', { maximumFractionDigits: 1 });
  return (
    <tr>
      <td>
        {l.name}
        <small>{l.basis}</small>
        <Typed
          className="product"
          placeholder="Brand or store"
          aria-label={`Brand or store for ${l.name}`}
          shown={l.product}
          read={(t) => t}
          selectAll={false}
          onChange={(product) => setItem(l.id, { product })}
        />
      </td>
      <td className="num">
        <Typed
          className="n"
          inputMode="decimal"
          aria-label={`Quantity of ${l.name}`}
          shown={String(l.qty)}
          read={optional}
          onChange={(v) => (v === undefined || v === l.autoQty ? setItem(l.id, {}, 'qty') : setItem(l.id, { qty: v }))}
        />
        <small>{l.unit}</small>
        {l.qty !== l.autoQty && (
          <button className="reset" onClick={() => setItem(l.id, {}, 'qty')}>
            Use {qty(l.autoQty)}
          </button>
        )}
      </td>
      <td className="num">
        <Typed
          className="n"
          inputMode="decimal"
          placeholder="$"
          aria-label={`Price per ${l.unit} of ${l.name}`}
          shown={l.price === null ? '' : String(l.price)}
          read={optional}
          onChange={(v) => (v === undefined ? setItem(l.id, {}, 'price') : setItem(l.id, { price: v }))}
        />
        {l.total !== null && <small>{money(l.total)}</small>}
      </td>
    </tr>
  );
}
