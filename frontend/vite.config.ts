import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_STATIC_DIR = path.resolve(__dirname, '../app/static');

const MIME_TYPES: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.html': 'text/html; charset=utf-8',
};

/**
 * Serve /characters/* and /static/* from ../app/static on local disk during `vite dev`
 * instead of round-tripping every asset over the remote AWS proxy.
 */
function localAppStaticPlugin(): Plugin {
  return {
    name: 'local-app-static',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        const urlPath = decodeURIComponent(req.url.split('?')[0]);
        let relPath: string | null = null;
        if (urlPath.startsWith('/characters/')) {
          relPath = urlPath.slice(1); // characters/...
        } else if (urlPath.startsWith('/static/')) {
          relPath = urlPath.slice('/static/'.length);
        }
        if (!relPath) return next();

        const filePath = path.resolve(APP_STATIC_DIR, relPath);
        if (!filePath.startsWith(APP_STATIC_DIR + path.sep)) return next();

        try {
          const stat = fs.statSync(filePath);
          if (!stat.isFile()) return next();
          const ext = path.extname(filePath).toLowerCase();
          res.statusCode = 200;
          res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
          res.setHeader('Content-Length', stat.size);
          res.setHeader('Cache-Control', 'no-cache');
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(filePath).pipe(res);
        } catch {
          next();
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localAppStaticPlugin()],
  server: {
    port: 5173,
    fs: { allow: ['.', '../app/static'] }, // visemes.mjs is shared with the legacy page under app/static
    proxy: {
      '/aws-api': {
        target: 'https://18-234-54-50.nip.io',
        changeOrigin: true,
        secure: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/aws-api/, ''),
      },
      '/local-api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/local-api/, ''),
      },
      '/characters': {
        target: 'https://18-234-54-50.nip.io',
        changeOrigin: true,
      },
      '/static': {
        target: 'https://18-234-54-50.nip.io',
        changeOrigin: true,
      },
    },
  },
});
