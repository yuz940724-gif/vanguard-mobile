import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  publicDir: 'site-static',
  build: { target: 'es2022', outDir: 'dist', chunkSizeWarningLimit: 950 },
});
