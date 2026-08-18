import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/**
 * Resolve the committed OpenAPI file. Never generate a spec from routes.
 * OPENAPI_YAML_PATH is set in the Docker image so the layout can flatten.
 */
export function resolveOpenApiYamlPath(): string {
  const fromEnv = process.env.OPENAPI_YAML_PATH;
  if (fromEnv) {
    return fromEnv;
  }

  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // apps/api/{src,dist} → repo packages/contracts/openapi/v1.yaml
    join(here, "../../../packages/contracts/openapi/v1.yaml"),
    join(process.cwd(), "packages/contracts/openapi/v1.yaml"),
    join(process.cwd(), "../../packages/contracts/openapi/v1.yaml"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    "committed OpenAPI not found (packages/contracts/openapi/v1.yaml); set OPENAPI_YAML_PATH",
  );
}

/** YAML → JSON object of the committed file. $refs stay as written. */
export function loadCommittedOpenApi(): unknown {
  const yamlPath = resolveOpenApiYamlPath();
  const raw = readFileSync(yamlPath, "utf8");
  return parse(raw);
}

function schemaDirFor(yamlPath: string): string {
  return resolve(dirname(yamlPath), "../schema");
}

function contained(root: string, target: string): boolean {
  const rel = relative(resolve(root), resolve(target));
  return rel !== "" && !rel.startsWith("..") && !rel.split(sep).includes("..");
}

function jsonPointer(doc: unknown, pointer: string): unknown {
  if (!pointer || pointer === "#") return doc;
  const raw = pointer.startsWith("#") ? pointer.slice(1) : pointer;
  const parts = raw
    .split("/")
    .filter(Boolean)
    .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  let current: unknown = doc;
  for (const part of parts) {
    if (!current || typeof current !== "object" || Array.isArray(current)) {
      throw new Error(`OpenAPI $ref pointer not found: ${pointer}`);
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Inline filesystem $refs (`../schema/*.json`) so Scalar does not fetch
 * `/schema/*` (those files are not a public route). `#/components/…` stays.
 * `/openapi.json` remains the committed file with refs as written.
 */
export function bundleCommittedOpenApi(doc: unknown = loadCommittedOpenApi()): unknown {
  const yamlPath = resolveOpenApiYamlPath();
  const schemaDir = schemaDirFor(yamlPath);
  const fileCache = new Map<string, unknown>();
  const done = new Map<string, unknown>();
  const inflight = new Set<string>();

  function loadSchemaFile(abs: string): unknown {
    const cached = fileCache.get(abs);
    if (cached !== undefined) return cached;
    if (!contained(schemaDir, abs) || !abs.endsWith(".json") || !existsSync(abs)) {
      throw new Error(`OpenAPI $ref outside packages/contracts/schema: ${abs}`);
    }
    const parsed = JSON.parse(readFileSync(abs, "utf8")) as unknown;
    fileCache.set(abs, parsed);
    return parsed;
  }

  function bundle(node: unknown, currentDir: string, currentDoc: unknown, root: boolean): unknown {
    if (Array.isArray(node)) {
      return node.map((item) => bundle(item, currentDir, currentDoc, root));
    }
    if (!node || typeof node !== "object") return node;

    const rec = node as Record<string, unknown>;
    const ref = rec.$ref;
    if (typeof ref === "string") {
      const { $ref: _ref, ...siblings } = rec;
      const hashAt = ref.indexOf("#");
      const filePart = hashAt === -1 ? ref : ref.slice(0, hashAt);
      const hash = hashAt === -1 ? "" : ref.slice(hashAt);

      let inlined: unknown;
      if (!filePart) {
        inlined = root ? { $ref: ref } : bundle(jsonPointer(currentDoc, hash), currentDir, currentDoc, false);
      } else {
        const abs = resolve(currentDir, filePart);
        const key = `${abs}${hash}`;
        const cached = done.get(key);
        if (cached !== undefined) {
          inlined = cached;
        } else if (inflight.has(key)) {
          inlined = {};
        } else {
          inflight.add(key);
          const fileDoc = loadSchemaFile(abs);
          const target = hash ? jsonPointer(fileDoc, hash) : fileDoc;
          inlined = bundle(target, dirname(abs), fileDoc, false);
          if (!hash && inlined && typeof inlined === "object" && !Array.isArray(inlined)) {
            const { $schema: _s, $id: _id, ...rest } = inlined as Record<string, unknown>;
            inlined = rest;
          }
          done.set(key, inlined);
          inflight.delete(key);
        }
      }

      if (Object.keys(siblings).length === 0) return inlined;
      if (inlined && typeof inlined === "object" && !Array.isArray(inlined)) {
        return { ...(inlined as Record<string, unknown>), ...siblings };
      }
      return inlined;
    }

    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rec)) {
      out[key] = bundle(value, currentDir, currentDoc, root);
    }
    return out;
  }

  return bundle(doc, dirname(yamlPath), doc, true);
}
