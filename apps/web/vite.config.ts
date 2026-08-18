import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';

const appRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(appRoot, '../..');
const visualAssets = path.resolve(repoRoot, 'packages/visual-spec/assets');
const API = 'http://127.0.0.1:8080';

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function visualFileFromRel(relRaw: string): string | null {
  const rel = decodeURIComponent(relRaw.split('?')[0] ?? '').replace(/^\/+/, '');
  if (!rel || rel.includes('\0') || path.isAbsolute(rel)) return null;
  const file = path.resolve(visualAssets, rel);
  const inside = path.relative(visualAssets, file);
  if (inside.startsWith('..') || path.isAbsolute(inside)) return null;
  try {
    if (!fs.statSync(file).isFile()) return null;
  } catch {
    return null;
  }
  return file;
}

function sendFile(file: string, res: ServerResponse): void {
  res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
}

/**
 * Fixture mode serves `/assets/visual/*` from packages/visual-spec/assets
 * so the rail works without the API. `/assets` is still proxied in api mode.
 */
function fixtureVisualAssets(enabled: boolean): Plugin {
  const mounted: Connect.NextHandleFunction = (req, res, next) => {
    const file = visualFileFromRel(req.url ?? '');
    if (!file) return next();
    sendFile(file, res);
  };

  const unmounted: Connect.NextHandleFunction = (req, res, next) => {
    const url = (req as IncomingMessage & { originalUrl?: string }).originalUrl ?? req.url ?? '';
    if (!url.startsWith('/assets/visual/')) return next();
    const file = visualFileFromRel(url.slice('/assets/visual/'.length));
    if (!file) return next();
    sendFile(file, res);
  };

  return {
    name: 'fixture-visual-assets',
    enforce: 'pre',
    configureServer(server) {
      if (enabled) server.middlewares.use('/assets/visual', mounted);
    },
    configurePreviewServer(server) {
      if (enabled) server.middlewares.use(unmounted);
    },
    closeBundle() {
      if (!enabled) return;
      fs.cpSync(visualAssets, path.resolve(appRoot, 'dist/assets/visual'), {
        recursive: true,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, ['TIMELINE_', 'VITE_']);
  const explicit = process.env.TIMELINE_DATA_SOURCE ?? env.TIMELINE_DATA_SOURCE;
  const dataSource: 'api' | 'fixtures' =
    explicit === 'api' || explicit === 'fixtures'
      ? explicit
      : mode === 'production'
        ? 'api'
        : 'fixtures';

  return {
    envDir: repoRoot,
    envPrefix: ['VITE_', 'TIMELINE_'],
    define: {
      'import.meta.env.TIMELINE_DATA_SOURCE': JSON.stringify(dataSource),
    },
    plugins: [react(), fixtureVisualAssets(dataSource === 'fixtures')],
    resolve: {
      alias: {
        // Consume library source; timeline package.json exports point at dist.
        '@space-centre/timeline': path.resolve(
          repoRoot,
          'packages/timeline/src/index.ts',
        ),
      },
    },
    server: {
      fs: { allow: [repoRoot] },
      proxy: {
        '/v1': API,
        '/assets': API,
        '/openapi.json': API,
        '/docs': API,
      },
    },
  };
});
