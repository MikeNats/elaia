import type { InspectView } from '@/shared';

// Folders, then their files: what the ticket touched so far.
function touched(files: { path: string }[]): [string, string[]][] {
  const byFolder = new Map<string, string[]>();
  for (const { path } of files) {
    const cut = path.lastIndexOf('/');
    const folder = cut < 0 ? '.' : path.slice(0, cut);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), path.slice(cut + 1)]);
  }
  return [...byFolder.entries()];
}

// Inspect's map in the right panel: the feature, its steps, and where the coder is now.
export function MapBlock({ view }: { view: InspectView }) {
  const { map, now } = view;
  return (
    <section className="facts-section map-block">
      <h3>Map</h3>
      {!map && <p className="muted">The map comes from the ticket's spec and plan.</p>}
      {map && (
        <>
          <div className="map-feature">{map.feature}</div>
          {map.business && <div className="map-why">Why: {map.business}</div>}
          <ol className="map-steps">
            {map.steps.map((s, i) => {
              const n = i + 1;
              const mark = now === null ? '' : n < now ? ' ✔' : n === now ? ' ◀ now' : '';
              return (
                <li key={n} className={n === now ? 'now' : ''}>
                  <div>
                    {s.title}
                    <span className="map-mark">{mark}</span>
                  </div>
                  {s.business && <div className="map-why">Business: {s.business}</div>}
                  <div className="map-why">Code: {s.code}</div>
                  {n === now &&
                    touched(view.files).map(([folder, names]) => (
                      <div key={folder} className="map-folder">
                        └ {folder}/ <span className="muted">{names.join(', ')}</span>
                      </div>
                    ))}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {!view.can.log && <p className="muted">Reasons come from the code and the plan only.</p>}
    </section>
  );
}
