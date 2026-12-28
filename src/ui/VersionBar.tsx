import type { Version } from '../model/types.ts';
import { CURRENT } from '../model/versions.ts';
import {
  deleteVersion,
  isCurrent,
  newVersion,
  openIt,
  renameVersion,
  saveVersion,
  useStore,
  versionName,
} from '../store.ts';
import { Text } from './fields.tsx';

export function VersionBar() {
  const doc = useStore((s) => s.doc),
    active = doc.versions.find((v) => v.id === doc.active);
  const day = (v: Version) => new Date(v.made).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' });
  const row = (id: string, name: string, note: string) => (
    <li key={id}>
      <button aria-current={id === doc.active || undefined} onClick={() => openIt(id)}>
        {name}
        <small>{note}</small>
      </button>
    </li>
  );
  return (
    <div id="versions">
      <details>
        <summary>
          <span>Version</span> <strong>{versionName(doc)}</strong>
        </summary>
        <div id="version-rows">
          <ul>
            {row(CURRENT, 'Current house', 'As it is today')}
            {doc.versions.map((v) => row(v.id, v.name, v.kept ? `Saved ${day(v)}` : 'Still changing'))}
          </ul>
          {active && (
            <div className="rename">
              <Text
                key={active.id}
                label="Name of this version"
                maxLength={60}
                value={active.name}
                onChange={renameVersion}
              />
              <button className="quiet" onClick={deleteVersion}>
                Delete
              </button>
            </div>
          )}
        </div>
      </details>
      {isCurrent(doc) ? (
        <button onClick={newVersion}>New version</button>
      ) : (
        <button onClick={saveVersion} disabled={active?.kept}>
          {active?.kept ? 'Saved' : 'Save version'}
        </button>
      )}
    </div>
  );
}
