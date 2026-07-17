import { defineConfig } from 'vite';

// Tauri frontend build.
export default defineConfig({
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
