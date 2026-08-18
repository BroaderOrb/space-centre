import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getTableName } from "drizzle-orm";
import { parseFixtureItem } from "./load-fixtures.js";
import { applySeed } from "./seed.js";

function fixtureRow() {
  return parseFixtureItem(
    {
      publicId: "sc-synth-1",
      net: "1957-10-04T19:28:34Z",
      netPrecision: "second",
      name: "Synth-1",
      vehicleFamily: "_generic",
      status: "success",
      class: "orbital",
      featured: false,
      sources: [
        {
          url: "https://example.test/sputnik",
          title: "catalog",
          kind: "encyclopedia",
          weight: 1,
        },
      ],
    },
    "synthetic/launches-50.json",
  );
}

function insertChain(result: unknown) {
  const promise = Promise.resolve(result);
  return {
    values() {
      return {
        onConflictDoUpdate() {
          return { returning: () => promise };
        },
        then: promise.then.bind(promise),
        catch: promise.catch.bind(promise),
      };
    },
  };
}

describe("applySeed", () => {
  it("runs child replace inside a transaction and rolls back on insert failure", async () => {
    const ops: string[] = [];
    let committed = false;
    const db = {
      insert() {
        throw new Error("applySeed must run writes inside db.transaction");
      },
      delete() {
        throw new Error("applySeed must run writes inside db.transaction");
      },
      async transaction(fn: (tx: unknown) => Promise<{ launches: number }>) {
        const tx = {
          insert(table: { _: unknown }) {
            const name = getTableName(table as never);
            ops.push(`insert:${name}`);
            if (name === "sources") {
              throw new Error("child insert failed");
            }
            if (name === "vehicles") {
              return insertChain([{ id: "v1", familyId: "_generic" }]);
            }
            if (name === "vehicle_configs") {
              return insertChain([{ id: "c1", slug: "_generic" }]);
            }
            if (name === "launches") {
              return insertChain([{ id: "l1", publicId: "sc-synth-1" }]);
            }
            return insertChain([]);
          },
          delete(table: { _: unknown }) {
            ops.push(`delete:${getTableName(table as never)}`);
            return { where: async () => undefined };
          },
        };
        try {
          const result = await fn(tx);
          committed = true;
          return result;
        } catch (error) {
          committed = false;
          throw error;
        }
      },
    };

    await assert.rejects(
      () => applySeed(db as never, [fixtureRow()]),
      /child insert failed/,
    );
    assert.equal(committed, false);
    assert.ok(ops.includes("delete:sources"));
    assert.ok(ops.includes("insert:sources"));
  });
});
