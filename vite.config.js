import { defineConfig } from 'vite';
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// Include lazy OCR workers in the first offline install, even before first use.
function offlineBundlePrecache() {
  return {
    name: 'offline-bundle-precache',
    enforce: 'post',
    configureServer(server) {
      // Vite appends ?import to ORT's dynamic import in development. Its
      // public-asset middleware normally rejects that URL for JS modules.
      const loader = '/ocr/paddle-v1/ort-wasm-simd-threaded.mjs';
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== loader) return next();
        res.setHeader('Content-Type', 'text/javascript');
        res.end(readFileSync(resolve(server.config.publicDir, loader.slice(1))));
      });
    },
    writeBundle(options) {
      const directory = resolve(options.dir || 'dist');
      const files = readdirSync(directory, { recursive: true }).map(String).filter((name) => statSync(resolve(directory, name)).isFile());
      const urls = files.map((name) => name.replaceAll('\\', '/')).filter((name) => name.startsWith('assets/') && /\.(?:js|mjs|css)$/.test(name)).map((name) => `/${name}`);
      const path = resolve(directory, 'sw.js');
      const source = readFileSync(path, 'utf8');
      writeFileSync(path, source.replace('const PRECACHE_URLS = [', `const PRECACHE_URLS = [\n  ...${JSON.stringify(urls)},`));
      for (const name of files) if (statSync(resolve(directory, name)).size > 25 * 1024 * 1024) this.error(`Pages asset exceeds 25 MiB: ${name}`);
    },
  };
}

export default defineConfig({
  optimizeDeps: { entries: ['index.html'], include: ['onnxruntime-web/wasm'] },
  plugins: [offlineBundlePrecache()],
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  },
   server: {
    proxy: {
      "/api": {
        target: "http://localhost:8788",
        changeOrigin: true
      }
    }
  }
});
