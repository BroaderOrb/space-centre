import {
  parseFamiliesMap,
  parseTimelineIndex,
  type TimelineIndex,
} from '@space-centre/timeline';

import launches50 from '../../../packages/fixtures/synthetic/launches-50.json';
import familiesJson from '../../../packages/visual-spec/gen/families.json';

export type TimelineDataSource = 'fixtures' | 'api';

export const DATA_SOURCE: TimelineDataSource =
  import.meta.env.TIMELINE_DATA_SOURCE === 'api' ? 'api' : 'fixtures';

const INDEX_QUERY = 'class=orbital&includeFeatured=false';

export function loadFamilies() {
  return parseFamiliesMap(familiesJson);
}

export async function loadIndex(): Promise<TimelineIndex> {
  if (DATA_SOURCE === 'fixtures') {
    return parseTimelineIndex(launches50);
  }

  const res = await fetch(`/v1/timeline/index?${INDEX_QUERY}`);
  if (!res.ok) {
    throw new Error(`GET /v1/timeline/index failed: ${res.status}`);
  }
  return parseTimelineIndex(await res.json());
}
