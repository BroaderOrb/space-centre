import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  loadFixtures,
  parseFixtureItem,
  resolveFixturesRoot,
} from "./load-fixtures.js";

describe("fixture seed input", () => {
  it("reads synthetic compact cards and ignores missing historical", () => {
    const loaded = loadFixtures(resolveFixturesRoot());
    assert.ok(loaded.files.some((file) => file.endsWith("launches-50.json")));
    assert.ok(loaded.files.some((file) => file.endsWith("year-400.json")));
    assert.equal(loaded.historicalPresent, false);
    assert.equal(loaded.launches.length, 450);
    assert.ok(loaded.launches.every((row) => row.featured === false));
    assert.ok(loaded.launches.every((row) => row.class === "orbital"));
    assert.ok(
      loaded.launches.some((row) => row.publicId.startsWith("sc-synth-")),
    );
  });

  it("accepts LaunchDraft snake_case used by historical fixtures", () => {
    const row = parseFixtureItem(
      {
        public_id: "1957-001",
        class: "orbital",
        status: "success",
        featured: true,
        net: "1957-10-04T19:28:34Z",
        net_precision: "second",
        name: "Sputnik 1",
        cospar_series: "1957-001",
        vehicle_family_id: "r-7",
        vehicle_config_slug: "r-7-8k71ps",
        visual: { family_id: "_generic", config_id: "_generic" },
        external_ids: [{ system: "norad", value: "00002" }],
        payload_groups: [
          {
            name: "Sputnik 1",
            count: 1,
            destination: "leo",
            is_primary: true,
            sort_order: 0,
          },
        ],
        sources: [
          {
            url: "https://example.test/sputnik",
            title: "catalog",
            kind: "structured_catalog",
            weight: 50,
          },
        ],
      },
      "historical/launches.json",
    );

    assert.equal(row.publicId, "1957-001");
    assert.equal(row.featured, false);
    assert.equal(row.cosparSeries, "1957-001");
    assert.equal(row.familyId, "r-7");
    assert.equal(row.configSlug, "r-7-8k71ps");
    assert.equal(row.visual?.familyId, "_generic");
    assert.equal(row.visual?.configId, "_generic");
    assert.equal(row.externalIds[0]?.value, "00002");
    assert.equal(row.payloadGroups[0]?.destination, "leo");
    assert.equal(row.sources[0]?.kind, "structured_catalog");
  });

  it("does not reuse visual.config_id as vehicle_configs.slug", () => {
    const draft = {
      class: "orbital",
      status: "success",
      featured: false,
      net: "1969-07-16T13:32:00Z",
      net_precision: "second",
      visual: { family_id: "_generic", config_id: "_generic" },
    };
    const r7 = parseFixtureItem(
      { ...draft, public_id: "1969-059", name: "Apollo 11", vehicle_family_id: "saturn-v" },
      "historical/launches.json",
    );
    const n1 = parseFixtureItem(
      { ...draft, public_id: "sc-19690703-n1-5l", name: "N-1 5L", vehicle_family_id: "n-1" },
      "historical/launches.json",
    );
    assert.equal(r7.configSlug, "saturn-v");
    assert.equal(n1.configSlug, "n-1");
    assert.notEqual(r7.configSlug, n1.configSlug);
    assert.equal(r7.visual?.configId, "_generic");
    assert.equal(n1.visual?.configId, "_generic");
  });

  it("fails the item when a present child is not a valid LaunchDraft row", () => {
    const base = {
      public_id: "1957-001",
      class: "orbital",
      status: "success",
      net: "1957-10-04T19:28:34Z",
      net_precision: "second",
      name: "Sputnik 1",
    };
    assert.throws(
      () =>
        parseFixtureItem(
          { ...base, external_ids: [{ system: "nope", value: "1" }] },
          "historical/launches.json",
        ),
      /external_ids\[0\] is invalid/,
    );
    assert.throws(
      () =>
        parseFixtureItem(
          {
            ...base,
            visual: {
              family_id: "_generic",
              config_id: "_generic",
              extra_beats: [{ t: 2, type: "liftoff" }],
            },
          },
          "historical/launches.json",
        ),
      /extra_beats\[0\] is invalid/,
    );
  });
});
