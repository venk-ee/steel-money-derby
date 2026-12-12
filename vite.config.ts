import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const here = import.meta.dirname;

// Relative base so the production build works from any static path
// (GitHub Pages project site included). Runtime files under public/
// (assets/) are copied to dist/ unchanged by Vite.
// Second page: agent.html — same game markup, agent-layer entry point.
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(here, 'index.html'),
        agent: resolve(here, 'agent.html'),
      },
    },
  },
});
