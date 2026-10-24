import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base path so it works seamlessly on https://<username>.github.io/<repo>/ or custom domain
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
  },
  server: {
    port: 5173,
    host: true,
  },
});
