import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

// Hash of everything in public/data. Data URLs carry it as ?v=, so a browser that cached
// yesterday's map (data is cached for a day) fetches the new files as soon as they change.
function dataVersion(dir = 'public/data') {
  const h = createHash('md5');
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true }).sort((a, b) => (a.parentPath + a.name).localeCompare(b.parentPath + b.name))) {
    if (e.isFile()) h.update(e.name).update(readFileSync(`${e.parentPath}/${e.name}`));
  }
  return h.digest('hex').slice(0, 10);
}

// Relative base so the build works from any sub-path (Render, GitHub Pages, a USB stick).
// In the dev server the version is taken once per page load instead, so data rebaked while the
// server is running (scripts/build_*.py) shows up on the next reload, not after a restart.
export default defineConfig(({ command }) => ({
  base: './',
  define: { __DATA_V__: command === 'serve' ? '(globalThis.__aaDataV ||= "dev" + Date.now().toString(36))' : JSON.stringify(dataVersion()) },
  build: { chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  // /auth and /api are the SSOJet server (Pages Functions). In development they run in
  // `npm run functions:dev` on :8788; see docs/SSOJET.md.
  server: { host: true, proxy: { '/auth': 'http://127.0.0.1:8788', '/api': 'http://127.0.0.1:8788' } },
}));
