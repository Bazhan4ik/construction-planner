import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from 'react';
import { frontParts } from '../model/front.ts';
import { formatArea, formatLength, money } from '../model/units.ts';
import { type TabId, hideToast, redo, setTab, undo, useStore } from '../store.ts';
import { BuildTab } from './BuildTab.tsx';
import { CostTab } from './CostTab.tsx';
import { FrontTab } from './FrontTab.tsx';
import { RedoIcon, UndoIcon } from './icons.tsx';
import { LotTab } from './LotTab.tsx';
import { RulesTab } from './RulesTab.tsx';
import { useShortcuts } from './shortcuts.ts';
import { SunroomTab } from './SunroomTab.tsx';
import { VersionBar } from './VersionBar.tsx';
import { Viewport } from './Viewport.tsx';

export function App() {
  useShortcuts();
  return (
    <>
      <Viewport />
      <Panel />
      <ToastBox />
    </>
  );
}

function Panel() {
  const { plan, change, rules, cost, tab, past, future, selection, tool } = useStore(),
    body = useRef<HTMLElement>(null);
  const size = [
    change.floorAdded > 0.05 && `${formatArea(change.floorAdded, plan.units)} of floor added`,
    plan.sunroom.show &&
      `Sunroom ${formatLength(plan.sunroom.width, plan.units)} × ${formatLength(plan.sunroom.projection, plan.units)}`,
  ]
    .filter(Boolean)
    .join(', ');
  const fails = rules.filter((r) => r.status === 'fail').length,
    warns = rules.filter((r) => r.status === 'warn').length;
  const tabs: { id: TabId; name: string; show: () => ReactNode; badge?: ReactNode }[] = [
    { id: 'build', name: 'Build', show: () => <BuildTab /> },
    ...(frontParts(plan) ? [{ id: 'front' as const, name: 'Front', show: () => <FrontTab /> }] : []),
    ...(plan.sunroom.show ? [{ id: 'sunroom' as const, name: 'Sunroom', show: () => <SunroomTab /> }] : []),
    { id: 'lot', name: 'Lot', show: () => <LotTab /> },
    {
      id: 'rules',
      name: 'Rules',
      show: () => <RulesTab />,
      badge: fails ? (
        <b className="fail" aria-label={`${fails} not allowed`}>
          {fails}
        </b>
      ) : warns ? (
        <b className="warn" aria-label={`${warns} to check`}>
          {warns}
        </b>
      ) : (
        <b className="pass">OK</b>
      ),
    },
    {
      id: 'cost',
      name: 'Cost',
      show: () => <CostTab />,
      badge: cost.started && (
        <b className="todo">
          {cost.total < 1e5
            ? money(Math.round(cost.total))
            : `$${Math.round(cost.total / 1000).toLocaleString('en-CA')}k`}
        </b>
      ),
    },
  ];
  const open = tabs.find((t) => t.id === tab) ?? tabs[0];
  const step = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    const to = tabs[(tabs.indexOf(open) + by + tabs.length) % tabs.length].id;
    setTab(to);
    document.getElementById(`tab-${to}`)?.focus();
  };
  // Start at the top when something else is shown.
  const picked = selection ? JSON.stringify(selection) : tool?.id;
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [open.id, picked]);
  return (
    <aside id="panel">
      <header>
        <h1>House planner</h1>
        <span id="size">{size}</span>
        <button className="icon" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo (⌘Z)">
          <UndoIcon />
        </button>
        <button className="icon" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo (⇧⌘Z)">
          <RedoIcon />
        </button>
      </header>
      <VersionBar />
      <div role="tablist" id="tabs" aria-label="Plan sections" onKeyDown={step}>
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={t === open}
            aria-controls="body"
            tabIndex={t === open ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.name}
            {t.badge}
          </button>
        ))}
      </div>
      <section id="body" ref={body} role="tabpanel" tabIndex={-1} aria-labelledby={`tab-${open.id}`}>
        {open.show()}
      </section>
    </aside>
  );
}

function ToastBox() {
  const toast = useStore((s) => s.toast);
  return (
    <div id="toast" className={toast ? 'on' : undefined} role="status" aria-live="polite">
      {toast && (
        <>
          {toast.text}
          {toast.undo && (
            <button
              onClick={() => {
                hideToast();
                undo();
              }}
            >
              Undo
            </button>
          )}
        </>
      )}
    </div>
  );
}
