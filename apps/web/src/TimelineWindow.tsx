import { useEffect, useRef, useState } from 'react';
import {
  mountTimeline,
  type TimelineHandle,
} from '@space-centre/timeline';

import { liveClient, loadFamilies, loadIndex } from './data-source';

export function TimelineWindow() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    let cancelled = false;
    let handle: TimelineHandle | undefined;

    void (async () => {
      try {
        const index = await loadIndex();
        if (cancelled) return;
        const live = liveClient();
        handle = await mountTimeline(el, {
          index,
          families: loadFamilies(),
          ...(live
            ? {
                fetchTimeline: live.fetchTimeline,
                fetchLaunch: live.fetchLaunch,
                fetchSources: live.fetchSources,
                fetchVisual: live.fetchVisual,
              }
            : {}),
        });
        if (cancelled) {
          handle.destroy();
          handle = undefined;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to mount timeline');
        }
      }
    })();

    return () => {
      cancelled = true;
      handle?.destroy();
    };
  }, []);

  return (
    <section className="timeline-window" aria-label="Launch timeline">
      {error ? <p className="timeline-error">{error}</p> : null}
      <div ref={hostRef} className="timeline-host" />
    </section>
  );
}
