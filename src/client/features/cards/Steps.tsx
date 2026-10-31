const MARKS = { done: '✓', now: '●', next: '○' } as const;

// The tool's own steps in a row: done ✓, now a blue ●, the rest to come. No steps from the tool: none.
export function Steps({
  stages,
  step,
}: {
  stages: { id: string; label: string }[];
  step: string | null;
}) {
  if (stages.length === 0) return null;
  const at = stages.findIndex((s) => s.id === step);
  const state = (i: number) => (at < 0 || i > at ? 'next' : i < at ? 'done' : 'now');
  return (
    <section className="facts-section">
      <h3>Steps</h3>
      <ol className="steps">
        {stages.map((s, i) => (
          <li key={s.id} className={`step ${state(i)}`}>
            <span className={`step-mark${state(i) === 'now' ? ' step-dot' : ''}`}>
              {MARKS[state(i)]}
            </span>
            <span>{s.label}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
