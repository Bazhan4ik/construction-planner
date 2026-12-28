import type { Rule, RuleGroup, Status } from '../model/rules.ts';
import { useStore } from '../store.ts';

const STATUS: Record<Status, string> = { fail: 'Not allowed', warn: 'Check this', todo: 'To do', pass: 'OK' },
  ORDER: Status[] = ['fail', 'warn', 'todo', 'pass'];
const GROUPS: [RuleGroup, string][] = [
  ['zoning', 'St. Thomas zoning'],
  ['code', 'Ontario Building Code'],
  ['steps', 'Permits and approvals'],
];

export function RulesTab() {
  const { rules, plan } = useStore(),
    count = (s: Status) => rules.filter((r) => r.status === s).length;
  return (
    <>
      <div className="sum">
        {ORDER.filter(count).map((s) => (
          <span key={s} className={`pill ${s}`}>
            {count(s)} {STATUS[s].toLowerCase()}
          </span>
        ))}
      </div>
      <p className="note after">
        {!plan.property.measured && (
          <>
            The lot is an <strong>estimate</strong> until you measure it, so distances to the lot lines aren’t reliable
            yet.{' '}
          </>
        )}
        This covers the main rules for this kind of work on a detached house in St. Thomas. It isn’t an approval: the
        city’s plan review decides.
      </p>
      {GROUPS.map(([key, title]) => {
        const list = rules
          .filter((r) => r.group === key)
          .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
        return (
          list.length > 0 && (
            <div key={key}>
              <h2>{title}</h2>
              {list.map((r, i) => (
                <RuleCard key={`${r.title}${i}`} rule={r} estimated={Boolean(r.usesLot) && !plan.property.measured} />
              ))}
            </div>
          )
        );
      })}
      <p className="note" style={{ marginTop: 16 }}>
        Rules read in December 2026 from Zoning By-law 50-88 (November 2026 consolidation), Building By-law 150-2016 and
        the 2024 Building Code. They can change.
      </p>
    </>
  );
}

function RuleCard({ rule: r, estimated }: { rule: Rule; estimated: boolean }) {
  return (
    <article className="rule">
      <div className="head">
        <h3>{r.title}</h3>
        <span className={`pill ${r.status}`}>
          {STATUS[r.status]}
          {estimated && ', estimated lot'}
        </span>
      </div>
      {r.need && (
        <dl>
          <dt>Your plan</dt>
          <dd>{r.actual}</dd>
          <dt>Rule</dt>
          <dd>{r.need}</dd>
        </dl>
      )}
      <p>{r.detail}</p>
      {r.url ? (
        <a href={r.url} target="_blank" rel="noopener">
          {r.ref}
        </a>
      ) : (
        <span className="ref">{r.ref}</span>
      )}
    </article>
  );
}
