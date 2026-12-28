import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** Keeps edits in a file, so they are there whichever port the server ends up on. */
function savedEdits(): Plugin {
  const file = fileURLToPath(new URL('./saved-edits.json', import.meta.url));
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      return {};
    }
  };
  return {
    name: 'saved-edits',
    apply: 'serve',
    transformIndexHtml: () => [
      {
        tag: 'script',
        children: `globalThis.sunroomSaved = ${JSON.stringify(read()).replace(/</g, '\\u003c')};`,
        injectTo: 'head-prepend',
      },
    ],
    configureServer(server) {
      server.middlewares.use('/saved-edits', (req, res, next) => {
        if (req.method !== 'PUT' || !/^application\/json/.test(req.headers['content-type'] ?? '')) return next();
        let body = '';
        req.on('data', (part) => {
          body += part;
          if (body.length > 2e6) req.destroy();
        });
        req.on('end', () => {
          try {
            if (!JSON.parse(body)?.plan) throw new Error('not a plan');
            writeFileSync(`${file}.tmp`, body);
            renameSync(`${file}.tmp`, file);
            res.statusCode = 204;
          } catch {
            res.statusCode = 400;
          }
          res.end();
        });
      });
    },
  };
}

// The build is one self-contained HTML file, so it can be emailed and opened by double-clicking.
export default defineConfig({
  plugins: [react(), viteSingleFile(), savedEdits()],
  // Starts at 5173 and moves to the next free port if another project is using it.
  server: { port: 5173, strictPort: false, watch: { ignored: ['**/saved-edits.json*'] } },
  build: { chunkSizeWarningLimit: 3000 },
});
