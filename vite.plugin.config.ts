import { defineConfig } from 'vite';

// Plugin build — single self-contained IIFE for Penpot SES sandbox.
// Runs AFTER the UI build (which wipes dist/), so emptyOutDir is false.
export default defineConfig({
  build: {
    emptyOutDir: false,
    rollupOptions: {
      input: 'src/plugin.ts',
      output: {
        format: 'iife',
        entryFileNames: 'plugin.js',
        inlineDynamicImports: true,
      },
    },
  },
});
