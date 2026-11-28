import { defineConfig } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Dev-only: lets the ?debug page save rendered destination previews into
// public/assets/previews/ (POST /__dev/preview?name=<id>, JPEG body). Only
// active under `vite serve`; names are restricted to [a-z0-9_-].
function previewWriter() {
  return {
    name: 'dev-preview-writer',
    apply: 'serve',
    configureServer(server) {
      const writer = (route, dir) => server.middlewares.use(route, (req, res) => {
        const name = new URL(req.url, 'http://x').searchParams.get('name') || '';
        if (req.method !== 'POST' || !/^[a-z0-9_-]{1,48}$/i.test(name)) { res.statusCode = 400; res.end('bad request'); return; }
        const chunks = []; let size = 0;
        req.on('data', (c) => { size += c.length; if (size > 8e6) { res.statusCode = 413; res.end('too large'); req.destroy(); } else chunks.push(c); });
        req.on('end', () => {
          if (res.writableEnded) return;
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, `${name}.jpg`), Buffer.concat(chunks));
          res.end('ok');
        });
      });
      writer('/__dev/preview', resolve(server.config.root, 'public/assets/previews'));
      // QA evidence sheets land next to the app, in ../qa
      writer('/__dev/qa', resolve(server.config.root, '../qa'));
    },
  };
}

// base './' keeps dist/ portable (sub-path hosting and file:// inspection)
export default defineConfig({
  base: './',
  plugins: [previewWriter()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/build/')) return 'three-core';
          if (id.includes('/node_modules/three/examples/')) return 'three-addons';
        },
      },
    },
  },
});
