export function About() {
  return (
    <main className="about">
      <h1>About</h1>
      <p>
        Space Centre is a horizontal window of every orbital space launch, each
        shown as the rocket that flew. Prompt a flown vehicle to play takeoff —
        stages, payload, and a return booster when that flight had one.
      </p>
      <p>
        Future flights sit on the same rail, greyed out: desaturated, no plume,
        no takeoff. Click or Space opens the scheduled card and sources only.
      </p>
      <p>
        The public HTTP contract is at{' '}
        <a href="/openapi.json">/openapi.json</a>. Human docs live at{' '}
        <a href="/docs">/docs</a>. Same origin as this site; no CORS.
      </p>
    </main>
  );
}
