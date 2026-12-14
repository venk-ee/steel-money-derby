import { copyFileSync, createReadStream, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const here = import.meta.dirname;

// Self-hosted ONNX Runtime WASM: copies the jsep glue + binary from the
// pinned onnxruntime-web package into dist/ort/ at build time and serves
// the same directory in dev. The runtime points wasmPaths at 'ort/'
// (see src/agent/drivers/onnxDriver.ts), so no CDN fetch is involved and
// the shipped binaries always match package.json.
const ORT_FILES = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];

function ortSelfHostPlugin(): Plugin {
  let outDir = resolve(here, 'dist');
  const ortSrcDir = resolve(here, 'node_modules/onnxruntime-web/dist');
  return {
    name: 'steel-money-ort-self-host',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      // Drop the hashed .wasm asset Vite emits from the bundle import: the
      // copies under ort/ are the ones actually loaded at runtime.
      for (const fileName of Object.keys(bundle)) {
        if (fileName.includes('ort-wasm-simd-threaded') && fileName.endsWith('.wasm')) {
          delete bundle[fileName];
        }
      }
    },
    closeBundle() {
      const destDir = resolve(outDir, 'ort');
      mkdirSync(destDir, { recursive: true });
      for (const file of ORT_FILES) {
        const src = resolve(ortSrcDir, file);
        if (existsSync(src)) copyFileSync(src, resolve(destDir, file));
      }
    },
    configureServer(server) {
      server.middlewares.use('/ort', (req, res, next) => {
        const file = (req.url ?? '').split('?')[0]!.replace(/^\//, '');
        if (!ORT_FILES.includes(file)) {
          next();
          return;
        }
        const src = resolve(ortSrcDir, file);
        if (!existsSync(src)) {
          next();
          return;
        }
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.setHeader('Cache-Control', 'no-cache');
        createReadStream(src).pipe(res);
      });
    },
  };
}

// Relative base so the production build works from any static path
// (GitHub Pages project site included). Runtime files under public/
// (assets/) are copied to dist/ unchanged by Vite.
// Second page: agent.html — same game markup, agent-layer entry point.
export default defineConfig({
  base: './',
  plugins: [ortSelfHostPlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(here, 'index.html'),
        agent: resolve(here, 'agent.html'),
      },
    },
  },
});
