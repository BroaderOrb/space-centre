import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
