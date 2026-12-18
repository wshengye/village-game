import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

declare const process: { env: Record<string, string | undefined> };

export default defineConfig({
  // GitHub Pages serves the game from /<repo-name>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH || '/',
  plugins: [preact()],
  server: { host: true },
  build: { target: 'es2022' },
});
