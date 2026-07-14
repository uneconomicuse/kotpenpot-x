import { defineConfig } from 'vite';
import livePreview from 'vite-live-preview';

// UI build — index.html entry, IIFE output (classic script, no ESM)
export default defineConfig({
  plugins: [
    livePreview(),
    {
      name: 'cors',
      configurePreviewServer(server) {
        server.middlewares.use((_req, res, next) => {
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', '*');
          if (_req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.end();
            return;
          }
          next();
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: { index: './index.html' },
      output: {
        format: 'iife',
        entryFileNames: '[name].js',
      },
    },
  },
  preview: {
    port: 4400,
  },
});
