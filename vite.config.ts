import { defineConfig } from 'vite';

// Relative base so the production build works from any static path
// (GitHub Pages project site included). Runtime files under public/
// (assets/) are copied to dist/ unchanged by Vite.
export default defineConfig({
  base: './',
});
