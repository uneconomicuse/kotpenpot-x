import { defineConfig } from 'vite';
import livePreview from 'vite-live-preview';

// UI build — index.html entry, ESM output. Runs in Penpot iframe (regular browser context).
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
        entryFileNames: '[name].js',
      },
    },
  },
  preview: {
    port: 4400,
  },
});
