import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_FAMILY_ID } from "./launch-logic.js";

export type FamilySpec = Record<string, unknown>;

const GENERIC_FAMILY: FamilySpec = {
  familyId: DEFAULT_FAMILY_ID,
  displayName: "Generic",
};

/**
 * Resolve packages/visual-spec/gen. YAML is authoring-only; the API reads
 * committed JSON so request handlers never parse YAML.
 */
export function resolveVisualSpecGenDir(): string | null {
  const fromEnv = process.env.VISUAL_SPEC_GEN_DIR;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../../packages/visual-spec/gen"),
    join(process.cwd(), "packages/visual-spec/gen"),
    join(process.cwd(), "../../packages/visual-spec/gen"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Bytes for GET /assets/visual. YAML stays authoring-only. */
export function resolveVisualSpecAssetsDir(): string | null {
  const fromEnv = process.env.VISUAL_ASSETS_DIR;
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../../packages/visual-spec/assets"),
    join(process.cwd(), "packages/visual-spec/assets"),
    join(process.cwd(), "../../packages/visual-spec/assets"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function loadVisualFamilies(dir?: string | null): Map<string, FamilySpec> {
  const families = new Map<string, FamilySpec>();
  families.set(DEFAULT_FAMILY_ID, { ...GENERIC_FAMILY });

  const root = dir === undefined ? resolveVisualSpecGenDir() : dir;
  if (!root || !existsSync(root)) return families;

  for (const name of readdirSync(root)) {
    if (!name.endsWith(".json")) continue;
    const path = join(root, name);
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as FamilySpec;
      const id =
        typeof parsed.familyId === "string"
          ? parsed.familyId
          : typeof parsed.family_id === "string"
            ? parsed.family_id
            : name.replace(/\.json$/, "");
      if (id.length === 0) continue;
      families.set(id, parsed);
    } catch {
      // skip unreadable gen files; _generic still serves
    }
  }
  if (!families.has(DEFAULT_FAMILY_ID)) {
    families.set(DEFAULT_FAMILY_ID, { ...GENERIC_FAMILY });
  }
  return families;
}

export function familySpec(
  families: Map<string, FamilySpec>,
  familyId: string,
): FamilySpec {
  return families.get(familyId) ?? families.get(DEFAULT_FAMILY_ID) ?? { ...GENERIC_FAMILY };
}
