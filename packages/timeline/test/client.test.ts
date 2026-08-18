import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  collectTimelineWindow,
  createTimelineClient,
  exclusiveToDate,
  followLaunchRedirect,
  isoDateUtc,
  launchUrl,
  MAX_TIMELINE_PAGES,
  mergeDateRanges,
  parseLaunchDetail,
  parseTimelinePage,
  rangeCovered,
  SITE_INDEX_QUERY,
  TIMELINE_PAGE_LIMIT,
  timelineIndexUrl,
  timelinePageUrl,
  visibleItemWindow,
} from '../dist/client.js';
import {
  beginHydrate,
  finishHydrate,
  HYDRATE_RETRY_MS,
  remainingWindow,
} from '../dist/hydrate.js';
import { applyTimelineCard } from '../dist/from-index.js';
import type {
  LaunchDetail,
  RailLaunch,
  RailMark,
  TimelineCard,
  TimelinePage,
  TimelineWindowQuery,
} from '../dist/types.js';

function card(
  publicId: string,
  net: string,
  extra: Partial<TimelineCard> = {},
): TimelineCard {
  return {
    publicId,
    net,
    netPrecision: 'second',
    name: publicId,
    vehicleFamily: '_generic',
    status: 'success',
    greyed: false,
    featured: false,
    hasAnimation: true,
    class: 'orbital',
    ...extra,
  };
}

function page(
  items: TimelineCard[],
  nextCursor?: string,
): TimelinePage {
  const result: TimelinePage = {
    items,
    from: '1957-10-01',
    to: '1958-01-01',
  };
  if (nextCursor !== undefined) result.nextCursor = nextCursor;
  return result;
}

describe('parseTimelinePage', () => {
  it('keeps nextCursor opaque and drops incomplete rows', () => {
    const parsed = parseTimelinePage({
      items: [
        card('1957-001', '1957-10-04T19:28:34Z', { name: 'Sputnik 1' }),
        { publicId: 'no-net' },
      ],
      nextCursor: 'aXY0cXN3eY2lk',
      from: '1957-10-01',
      to: '1958-01-01',
    });
    assert.equal(parsed.items.length, 1);
    assert.equal(parsed.items[0]?.name, 'Sputnik 1');
    assert.equal(parsed.nextCursor, 'aXY0cXN3eY2lk');
  });
});

describe('collectTimelineWindow', () => {
  it('follows nextCursor until to is covered and never sends offset', async () => {
    const seen: TimelineWindowQuery[] = [];
    const pages: TimelinePage[] = [
      page(
        [card('a', '1957-10-04T00:00:00Z'), card('b', '1957-11-03T00:00:00Z')],
        'cursor-1',
      ),
      page(
        [card('c', '1957-12-15T00:00:00Z'), card('d', '1958-01-01T00:00:00Z')],
        'cursor-should-not-run',
      ),
    ];

    const result = await collectTimelineWindow(async (query) => {
      seen.push(query);
      const next = pages.shift();
      assert.ok(next);
      return next;
    }, { from: '1957-10-01', to: '1958-01-01', limit: TIMELINE_PAGE_LIMIT });

    assert.equal(seen.length, 2);
    assert.equal(seen[0]?.cursor, undefined);
    assert.equal(seen[1]?.cursor, 'cursor-1');
    assert.ok(seen.every((query) => !('offset' in query)));
    assert.deepEqual(
      result.items.map((item) => item.publicId),
      ['a', 'b', 'c', 'd'],
    );
    assert.equal(result.complete, true);
    assert.equal(result.coveredTo, '1958-01-01');
  });

  it('stops when nextCursor is absent', async () => {
    const result = await collectTimelineWindow(async () => {
      return page([card('only', '1957-10-04T00:00:00Z')]);
    }, { from: '1957-10-01', to: '1958-01-01' });

    assert.equal(result.items.length, 1);
    assert.equal(result.complete, true);
  });

  it('follows nextCursor when a page has no parseable items', async () => {
    const seen: TimelineWindowQuery[] = [];
    const pages: TimelinePage[] = [
      page([], 'cursor-hole'),
      page([card('a', '1957-10-04T00:00:00Z')]),
    ];
    const result = await collectTimelineWindow(async (query) => {
      seen.push(query);
      const next = pages.shift();
      assert.ok(next);
      return next;
    }, { from: '1957-10-01', to: '1958-01-01' });

    assert.equal(seen.length, 2);
    assert.equal(seen[1]?.cursor, 'cursor-hole');
    assert.equal(result.complete, true);
    assert.equal(result.coveredTo, '1958-01-01');
    assert.equal(result.items[0]?.publicId, 'a');
  });

  it('sends a caller-supplied cursor on page 1', async () => {
    const seen: TimelineWindowQuery[] = [];
    await collectTimelineWindow(async (query) => {
      seen.push(query);
      return page([card('z', '1957-10-04T00:00:00Z')]);
    }, {
      from: '1957-10-01',
      to: '1958-01-01',
      cursor: 'resume-me',
    });

    assert.equal(seen.length, 1);
    assert.equal(seen[0]?.cursor, 'resume-me');
    assert.ok(!('offset' in (seen[0] ?? {})));
  });

  it('does not repeat the first page after a cap + beginHydrate resume', async () => {
    const firstPages: TimelinePage[] = [];
    for (let i = 1; i <= MAX_TIMELINE_PAGES; i += 1) {
      firstPages.push(
        page([card(`a${i}`, '1957-12-31T12:00:00Z')], `c${i}`),
      );
    }

    let firstIdx = 0;
    const first = await collectTimelineWindow(async (query) => {
      if (firstIdx === 0) assert.equal(query.cursor, undefined);
      const next = firstPages[firstIdx];
      firstIdx += 1;
      assert.ok(next);
      return next;
    }, { from: '1957-12-31', to: '1958-01-01' });

    assert.equal(first.complete, false);
    assert.equal(first.items[0]?.publicId, 'a1');
    assert.equal(first.resumeCursor, `c${MAX_TIMELINE_PAGES}`);

    const requested = { from: '1957-12-31', to: '1958-01-01' };
    const planned = beginHydrate(
      requested,
      finishHydrate({ covered: [] }, requested, first),
    );
    assert.ok(planned);
    assert.equal(planned.cursor, first.resumeCursor);

    const seen: Array<string | undefined> = [];
    const second = await collectTimelineWindow(async (query) => {
      seen.push(query.cursor);
      return page([card('leftover', '1957-12-31T20:00:00Z')]);
    }, planned);

    assert.deepEqual(seen, [first.resumeCursor]);
    assert.deepEqual(
      second.items.map((item) => item.publicId),
      ['leftover'],
    );
    assert.ok(!first.items.some((item) => item.publicId === 'leftover'));
    assert.ok(!second.items.some((item) => item.publicId === 'a1'));
  });

  it('does not cover the last net day when the page cap is hit', async () => {
    let n = 0;
    const result = await collectTimelineWindow(async () => {
      n += 1;
      return page([card(`p${n}`, '1957-12-31T12:00:00Z')], 'more');
    }, { from: '1957-10-01', to: '1958-01-01' });

    assert.equal(n, MAX_TIMELINE_PAGES);
    assert.equal(result.complete, false);
    assert.equal(result.coveredTo, '1957-12-31');
    assert.equal(result.resumeCursor, 'more');
    assert.equal(
      rangeCovered(
        [{ from: '1957-10-01', to: result.coveredTo }],
        '1957-10-01',
        '1958-01-01',
      ),
      false,
    );
  });
});

describe('hydrate resume', () => {
  it('resumes from the last net day with the opaque cursor', () => {
    const requested = { from: '1957-10-01', to: '1958-01-01' };
    const visible = requested;
    const afterCap = finishHydrate({ covered: [] }, requested, {
      items: [],
      coveredTo: '1957-12-31',
      complete: false,
      resumeCursor: 'more',
    });
    assert.deepEqual(afterCap.covered, [
      { from: '1957-10-01', to: '1957-12-31' },
    ]);
    const next = beginHydrate(visible, afterCap);
    assert.ok(next);
    assert.equal(next.from, '1957-12-31');
    assert.equal(next.to, '1958-01-01');
    assert.equal(next.cursor, 'more');
    assert.ok(!('offset' in next));
  });

  it('does not mark a same-day cap as covered and retries with the cursor', () => {
    const requested = { from: '1957-12-31', to: '1958-01-01' };
    const afterCap = finishHydrate({ covered: [] }, requested, {
      items: [],
      coveredTo: '1957-12-31',
      complete: false,
      resumeCursor: 'more',
    });
    assert.deepEqual(afterCap.covered, []);
    const next = beginHydrate(requested, afterCap);
    assert.ok(next);
    assert.equal(next.from, '1957-12-31');
    assert.equal(next.cursor, 'more');
  });

  it('retries the same window after a failed fetch', () => {
    const visible = { from: '1957-10-01', to: '1958-01-01' };
    const failed = { covered: [] };
    const retry = beginHydrate(visible, failed);
    assert.ok(retry);
    assert.equal(retry.from, '1957-10-01');
    assert.equal(retry.cursor, undefined);
    assert.equal(HYDRATE_RETRY_MS > 0, true);
    assert.deepEqual(remainingWindow(visible, []), visible);
  });
});

describe('followLaunchRedirect', () => {
  it('keeps the survivor payload on 200 + redirectTo', async () => {
    const hits: string[] = [];
    const detail = await followLaunchRedirect(async (id) => {
      hits.push(id);
      return {
        id: 'uuid-s',
        publicId: 'survivor',
        name: 'Survivor',
        net: '1961-04-12T00:00:00Z',
        status: 'success',
        greyed: false,
        class: 'orbital',
        featured: false,
        redirectTo: 'survivor',
      };
    }, 'loser');

    assert.deepEqual(hits, ['loser']);
    assert.equal(detail.publicId, 'survivor');
    assert.equal(detail.redirectTo, 'survivor');
  });

  it('hops once when the first body is still the loser', async () => {
    const hits: string[] = [];
    const detail = await followLaunchRedirect(async (id) => {
      hits.push(id);
      if (id === 'loser') {
        return {
          id: 'uuid-l',
          publicId: 'loser',
          name: 'Loser',
          net: '1961-04-12T00:00:00Z',
          status: 'success',
          greyed: false,
          class: 'orbital',
          featured: false,
          redirectTo: 'survivor',
        };
      }
      return {
        id: 'uuid-s',
        publicId: 'survivor',
        name: 'Survivor',
        net: '1961-04-12T00:00:00Z',
        status: 'success',
        greyed: false,
        class: 'orbital',
        featured: false,
      };
    }, 'loser');

    assert.deepEqual(hits, ['loser', 'survivor']);
    assert.equal(detail.publicId, 'survivor');
    assert.equal(detail.redirectTo, 'survivor');
  });

  it('ignores redirectTo when already on the survivor', async () => {
    const hits: string[] = [];
    const first: LaunchDetail = {
      id: 'uuid-s',
      publicId: 'survivor',
      name: 'Survivor',
      net: '1961-04-12T00:00:00Z',
      status: 'success',
      greyed: false,
      class: 'orbital',
      featured: false,
      redirectTo: 'survivor',
    };
    const detail = await followLaunchRedirect(async (id) => {
      hits.push(id);
      return first;
    }, 'survivor');
    assert.deepEqual(hits, ['survivor']);
    assert.equal(detail.publicId, 'survivor');
  });
});

describe('parseLaunchDetail', () => {
  it('accepts public_id and optional redirectTo', () => {
    const detail = parseLaunchDetail({
      id: 'uuid-1',
      public_id: 'sc-19860128-challenger',
      name: 'Challenger',
      net: '1986-01-28T16:38:00Z',
      status: 'failure',
      greyed: false,
      class: 'orbital',
      featured: false,
      redirectTo: 'survivor',
    });
    assert.equal(detail.publicId, 'sc-19860128-challenger');
    assert.equal(detail.redirectTo, 'survivor');
  });
});

describe('date ranges', () => {
  it('merges overlapping windows and reports coverage', () => {
    const merged = mergeDateRanges([
      { from: '1957-10-01', to: '1958-01-01' },
      { from: '1957-12-01', to: '1958-03-01' },
    ]);
    assert.deepEqual(merged, [{ from: '1957-10-01', to: '1958-03-01' }]);
    assert.equal(
      rangeCovered(merged, '1957-11-01', '1958-02-01'),
      true,
    );
    assert.equal(
      rangeCovered(merged, '1957-11-01', '1958-04-01'),
      false,
    );
  });

  it('builds exclusive to from an instant', () => {
    assert.equal(isoDateUtc(Date.UTC(1957, 9, 4)), '1957-10-04');
    assert.equal(exclusiveToDate(Date.UTC(1957, 9, 4)), '1957-10-05');
  });
});

describe('visibleItemWindow', () => {
  it('uses item marks only, not year stacks', () => {
    const launches = new Map<string, RailLaunch>([
      [
        'a',
        {
          id: 'a',
          publicId: 'a',
          netMs: Date.UTC(1969, 6, 16),
          net: '1969-07-16T13:32:00Z',
          familyId: '_generic',
          name: 'A',
          status: 'success',
          greyed: false,
          class: 'orbital',
          featured: false,
          sources: [],
        },
      ],
    ]);
    const marks: RailMark[] = [
      {
        id: 'a',
        x: 10,
        y: 0,
        kind: 'item',
        year: 1969,
        count: 1,
      },
      {
        id: 'year-2025-stack-0',
        x: 20,
        y: 0,
        kind: 'stack',
        year: 2025,
        count: 329,
      },
    ];
    const window = visibleItemWindow(marks, launches, 0, 40);
    assert.deepEqual(window, { from: '1969-07-16', to: '1969-07-17' });
  });
});

describe('applyTimelineCard', () => {
  it('overlays card name onto the index row', () => {
    const launch: RailLaunch = {
      id: '1957-001',
      publicId: '1957-001',
      netMs: Date.UTC(1957, 9, 4),
      net: '1957-10-04T19:28:34Z',
      familyId: 'r-7',
      name: '1957-001',
      status: 'success',
      greyed: false,
      class: 'orbital',
      featured: false,
      sources: [],
    };
    const next = applyTimelineCard(
      launch,
      card('1957-001', '1957-10-04T19:28:34Z', {
        name: 'Sputnik 1',
        vehicleFamily: 'r-7',
      }),
    );
    assert.equal(next.name, 'Sputnik 1');
    assert.equal(next.familyId, 'r-7');
  });
});

describe('createTimelineClient', () => {
  it('hits index and windowed cards, never the catalog list', async () => {
    const urls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/v1/timeline/index')) {
        return new Response(
          JSON.stringify({
            generatedAt: '2026-08-18T00:00:00Z',
            count: 1,
            items: [
              {
                publicId: '1957-001',
                net: '1957-10-04T19:28:34Z',
                familyId: 'r-7',
                status: 'success',
                class: 'orbital',
                greyed: false,
                featured: false,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/timeline?')) {
        return new Response(
          JSON.stringify({
            items: [
              card('1957-001', '1957-10-04T19:28:34Z', { name: 'Sputnik 1' }),
            ],
            from: '1957-10-01',
            to: '1958-01-01',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/launches/loser')) {
        return new Response(
          JSON.stringify({
            id: 'uuid-s',
            public_id: 'survivor',
            name: 'Survivor',
            net: '1961-04-12T00:00:00Z',
            status: 'success',
            greyed: false,
            class: 'orbital',
            featured: false,
            redirectTo: 'survivor',
          }),
          { status: 200 },
        );
      }
      return new Response('missing', { status: 404 });
    };

    const client = createTimelineClient({ baseUrl: '', fetch: fetchMock });
    const index = await client.fetchIndex();
    assert.equal(index.items[0]?.publicId, '1957-001');

    const window = await client.fetchWindow({
      from: '1957-10-01',
      to: '1958-01-01',
      class: SITE_INDEX_QUERY.class,
      includeFeatured: false,
    });
    assert.equal(window.items[0]?.name, 'Sputnik 1');

    const launch = await client.fetchLaunch('loser');
    assert.equal(launch.redirectTo, 'survivor');

    assert.ok(urls.some((url) => url.startsWith('/v1/timeline/index?')));
    assert.ok(urls.some((url) => url.startsWith('/v1/timeline?')));
    assert.ok(urls.every((url) => !url.startsWith('/v1/launches?')));
    assert.ok(urls.every((url) => !url.includes('offset=')));
    assert.equal(
      timelineIndexUrl('', SITE_INDEX_QUERY),
      '/v1/timeline/index?class=orbital&includeFeatured=false',
    );
    assert.equal(
      timelinePageUrl('', {
        from: '1957-10-01',
        to: '1958-01-01',
        cursor: 'abc',
      }),
      '/v1/timeline?from=1957-10-01&to=1958-01-01&limit=200&cursor=abc',
    );
    assert.equal(launchUrl('', '1957-001'), '/v1/launches/1957-001');
  });
});

describe('live hydrate contract', () => {
  it('loads index once, pages cards, hops redirectTo, never lists the catalog', async () => {
    const urls: string[] = [];
    let indexHits = 0;
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/v1/timeline/index')) {
        indexHits += 1;
        return new Response(
          JSON.stringify({
            generatedAt: '2026-08-18T00:00:00Z',
            count: 2,
            items: [
              {
                publicId: '1957-001',
                net: '1957-10-04T19:28:34Z',
                familyId: 'r-7',
                status: 'success',
                class: 'orbital',
                greyed: false,
                featured: false,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/timeline?') && !url.includes('cursor=')) {
        return new Response(
          JSON.stringify({
            items: [card('1957-001', '1957-10-04T19:28:34Z', { name: 'Sputnik 1' })],
            nextCursor: 'opaque-cursor',
            from: '1957-10-01',
            to: '1958-01-01',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/timeline?') && url.includes('cursor=opaque-cursor')) {
        return new Response(
          JSON.stringify({
            items: [card('1957-002', '1957-11-03T00:00:00Z')],
            from: '1957-10-01',
            to: '1958-01-01',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/launches/loser')) {
        return new Response(
          JSON.stringify({
            id: 'uuid-l',
            public_id: 'loser',
            name: 'Loser',
            net: '1961-04-12T00:00:00Z',
            status: 'success',
            greyed: false,
            class: 'orbital',
            featured: false,
            redirectTo: 'survivor',
          }),
          { status: 200 },
        );
      }
      if (url.includes('/v1/launches/survivor')) {
        return new Response(
          JSON.stringify({
            id: 'uuid-s',
            public_id: 'survivor',
            name: 'Survivor',
            net: '1961-04-12T00:00:00Z',
            status: 'success',
            greyed: false,
            class: 'orbital',
            featured: false,
          }),
          { status: 200 },
        );
      }
      return new Response('missing', { status: 404 });
    };

    const client = createTimelineClient({ baseUrl: '', fetch: fetchMock });
    const index = await client.fetchIndex();
    assert.equal(index.items.length, 1);
    assert.equal(indexHits, 1);

    const window = await client.fetchWindow({
      from: '1957-10-01',
      to: '1958-01-01',
      class: SITE_INDEX_QUERY.class,
      includeFeatured: false,
    });
    assert.deepEqual(
      window.items.map((item) => item.publicId),
      ['1957-001', '1957-002'],
    );
    assert.equal(window.complete, true);

    const detail = await followLaunchRedirect(client.fetchLaunch, 'loser');
    assert.equal(detail.publicId, 'survivor');
    assert.equal(detail.redirectTo, 'survivor');

    assert.equal(indexHits, 1);
    assert.ok(urls.some((url) => url.includes('cursor=opaque-cursor')));
    assert.ok(urls.every((url) => !url.startsWith('/v1/launches?')));
    assert.ok(urls.every((url) => !url.includes('offset=')));
  });
});
