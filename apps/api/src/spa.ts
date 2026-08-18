import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { Context } from "hono";

/**
 * Vite SPA + visual-spec bytes. Site GETs are not API quota (a rail load
 * fetches many SVGs and would blow the anonymous 60/min bucket).
 */

const MIME: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

export const PLACEHOLDER_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Space Centre</title>
  </head>
  <body>
    <p>Space Centre</p>
    <p><a href="/v1/health">/v1/health</a> · <a href="/openapi.json">/openapi.json</a></p>
  </body>
</html>
`;

export function isPublicSitePath(path: string): boolean {
  return path === "/" || path === "/about" || path.startsWith("/assets/");
}

function hereDir(): string {
  return dirname(fileURLToPath(import.meta.url));
}

function hasIndex(dir: string): boolean {
  return existsSync(join(dir, "index.html"));
}

/** WEB_DIST=off disables auto-detect so a leftover local dist is not served. */
export function resolveWebRoot(override?: string | null): string | null {
  if (override === null) return null;
  if (typeof override === "string") {
    return hasIndex(override) ? override : null;
  }
  const fromEnv = process.env.WEB_DIST;
  if (fromEnv === "off" || fromEnv === "0") return null;
  if (fromEnv && hasIndex(fromEnv)) return fromEnv;
  const candidates = [
    join(hereDir(), "../../web/dist"),
    join(process.cwd(), "apps/web/dist"),
    join(process.cwd(), "../web/dist"),
  ];
  for (const candidate of candidates) {
    if (hasIndex(candidate)) return candidate;
  }
  return null;
}

export function safeFileUnder(root: string, relRaw: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(relRaw.split("?")[0] ?? "").replace(/^[/\\]+/, "");
  } catch {
    // Malformed % sequences must 404, not 500 (URIError).
    return null;
  }
  if (!rel || rel.includes("\0") || rel.endsWith("/") || rel.endsWith("\\")) return null;
  const file = resolve(root, rel);
  const inside = relative(root, file);
  if (!inside || inside.startsWith("..") || isAbsolute(inside)) return null;
  try {
    if (!statSync(file).isFile()) return null;
  } catch {
    return null;
  }
  return file;
}

function sendFile(
  c: Context,
  file: string,
  cache: "html" | "hashed" | "visual",
): Response {
  const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
  // index.html must revalidate so a new image's hashed JS is picked up.
  const cacheControl =
    cache === "html"
      ? "no-cache"
      : cache === "hashed"
        ? "public, max-age=31536000, immutable"
        : "public, max-age=86400";
  return c.body(readFileSync(file), 200, {
    "content-type": type,
    "cache-control": cacheControl,
  });
}

function readIndex(webRoot: string | null): string | null {
  if (!webRoot) return null;
  const file = join(webRoot, "index.html");
  if (!existsSync(file)) return null;
  return readFileSync(file, "utf8");
}

export function serveHome(c: Context, webRoot: string | null): Response {
  const html = readIndex(webRoot);
  if (!html) return c.html(PLACEHOLDER_HTML);
  c.header("cache-control", "no-cache");
  return c.html(html);
}

export function serveAbout(c: Context, webRoot: string | null): Response {
  const html = readIndex(webRoot);
  if (!html) return c.html(PLACEHOLDER_HTML);
  c.header("cache-control", "no-cache");
  return c.html(html);
}

export function serveVisualAsset(c: Context, assetsRoot: string | null): Response {
  if (!assetsRoot) return c.json({ error: "not_found" }, 404);
  const rel = c.req.path.slice("/assets/visual/".length);
  const file = safeFileUnder(assetsRoot, rel);
  if (!file) return c.json({ error: "not_found" }, 404);
  return sendFile(c, file, "visual");
}

export function serveWebAsset(c: Context, webRoot: string | null): Response {
  if (!webRoot) return c.json({ error: "not_found" }, 404);
  if (c.req.path.startsWith("/assets/visual/")) {
    return c.json({ error: "not_found" }, 404);
  }
  const rel = c.req.path.replace(/^\/+/, "");
  const file = safeFileUnder(webRoot, rel);
  if (!file) return c.json({ error: "not_found" }, 404);
  return sendFile(c, file, "hashed");
}
