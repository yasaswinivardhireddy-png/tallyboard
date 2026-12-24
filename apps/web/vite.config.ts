import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { demoPolicy, preloadFont } from './plugins/page.ts';

/**
 * Modes:
 * - default: the real app, served by apps/server.
 * - VITE_DEMO=1: the live demo, where the API runs in a Web Worker and no server is needed.
 * - NO_SPLIT=1: everything in one file. Only used to measure what code splitting saves.
 */
const isDemo = process.env.VITE_DEMO === '1';

export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss(), preloadFont(), ...(isDemo ? [demoPolicy()] : [])],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify(isDemo) },
  worker: { format: 'es' },
  build: {
    outDir: process.env.OUT_DIR ?? 'dist',
    target: 'baseline-widely-available',
    manifest: 'manifest.json',
    sourcemap: false,
    // A data: URL for a small image or font would need a weaker policy.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 450,
    rolldownOptions: process.env.NO_SPLIT === '1' ? { output: { codeSplitting: false } } : {},
  },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8787' } },
});
