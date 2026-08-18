import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Context, Hono } from "hono";
import { DEFAULT_FAMILY_ID } from "./launch-logic.js";

const FAMILY_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const FILE_RE = /^[A-Za-z0-9._-]+\.(svg|png)$/i;

/** Playable Week-0 stand-in when PR-004 has not shipped family bytes yet. */
const GENERIC_STUB_SVG = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 64" role="img" aria-label="generic rocket">
  <rect x="8" y="10" width="8" height="36" fill="#6b7280"/>
  <polygon points="12,2 20,10 4,10" fill="#6b7280"/>
  <polygon points="8,46 4,62 12,54 20,62 16,46" fill="#9ca3af"/>
</svg>
`;

/**
 * Resolve packages/visual-spec/assets. VISUAL_SPEC_ASSETS_DIR flattens the
 * Docker layout; missing dir is ok until PR-004 (_generic stub still serves).
 */
export function resolveVisualSpecAssetsDir(): string | null {
  const fromEnv = process.env.VISUAL_SPEC_ASSETS_DIR;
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

function contentType(file: string): string | null {
  if (file.toLowerCase().endsWith(".svg")) return "image/svg+xml; charset=utf-8";
  if (file.toLowerCase().endsWith(".png")) return "image/png";
  return null;
}

function isGenericLod(familyId: string, file: string): boolean {
  return familyId === DEFAULT_FAMILY_ID && /^(glyph|silhouette|detailed)\.(svg|png)$/i.test(file);
}

function safeAssetPath(root: string, familyId: string, file: string): string | null {
  const resolved = resolve(root, familyId, file);
  const rel = relative(resolve(root), resolved);
  if (!rel || rel.startsWith("..") || rel.split(sep).includes("..")) return null;
  return resolved;
}

export function mountVisualAssets(app: Hono, assetsDir?: string | null): void {
  const root = assetsDir === undefined ? resolveVisualSpecAssetsDir() : assetsDir;

  app.get("/assets/visual/:familyId/:file", (c) => serveVisualAsset(c, root));
}

function decodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function serveVisualAsset(c: Context, root: string | null): Response {
  const familyId = decodeSegment(c.req.param("familyId") ?? "");
  const file = decodeSegment(c.req.param("file") ?? "");
  if (
    familyId === null ||
    file === null ||
    !FAMILY_RE.test(familyId) ||
    !FILE_RE.test(file) ||
    familyId.includes("..") ||
    file.includes("..") ||
    familyId.includes("/") ||
    file.includes("/")
  ) {
    return c.json({ error: "not_found" }, 404);
  }

  const type = contentType(file);
  if (!type) return c.json({ error: "not_found" }, 404);

  if (root) {
    const path = safeAssetPath(root, familyId, file);
    if (path && existsSync(path)) {
      const body = readFileSync(path);
      return c.body(body, 200, {
        "Content-Type": type,
        "Cache-Control": "public, max-age=3600",
      });
    }
  }

  if (isGenericLod(familyId, file) && file.toLowerCase().endsWith(".svg")) {
    return c.body(GENERIC_STUB_SVG, 200, {
      "Content-Type": type,
      "Cache-Control": "public, max-age=3600",
    });
  }

  return c.json({ error: "not_found" }, 404);
}
