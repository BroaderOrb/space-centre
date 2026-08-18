import {
  createTimelineClient,
  parseFamiliesMap,
  parseTimelineIndex,
  type TimelineClient,
  type TimelineIndex,
} from '@space-centre/timeline';

import launches50 from '../../../packages/fixtures/synthetic/launches-50.json';
import familiesJson from '../../../packages/visual-spec/gen/families.json';

export type TimelineDataSource = 'fixtures' | 'api';

/** Fixture mode stays the default until F03 flips production. */
export const DATA_SOURCE: TimelineDataSource =
  import.meta.env.TIMELINE_DATA_SOURCE === 'api' ? 'api' : 'fixtures';

const live =
  DATA_SOURCE === 'api' ? createTimelineClient({ baseUrl: '' }) : undefined;

export function loadFamilies() {
  return parseFamiliesMap(familiesJson);
}

export function liveClient(): TimelineClient | undefined {
  return live;
}

export async function loadIndex(): Promise<TimelineIndex> {
  if (!live) {
    return parseTimelineIndex(launches50);
  }
  return live.fetchIndex();
}
