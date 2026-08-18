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
    assert.equal(row.visual?.familyId, "_generic");
    assert.equal(row.externalIds[0]?.value, "00002");
    assert.equal(row.payloadGroups[0]?.destination, "leo");
    assert.equal(row.sources[0]?.kind, "structured_catalog");
  });
});
