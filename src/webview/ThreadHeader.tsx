// The chat's title and Show details.
export function ThreadHeader(p: {
  title: string;
  hidden: number;
  details: boolean;
  onToggle(): void;
}) {
  return (
    <header className="thread-header">
      <h2>{p.title}</h2>
      <div className="thread-tools">
        {p.hidden > 0 && (
          <button className="link" onClick={p.onToggle}>
            {p.details ? 'Hide details' : `Show details (${p.hidden} hidden)`}
          </button>
        )}
      </div>
    </header>
  );
}
