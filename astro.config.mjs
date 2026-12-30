import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCertificate } from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'astro/config';

const offlineFiles = {
  name: 'offline-files',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const worker = new URL('sw.js', dir);
      const hash = createHash('sha256').update(await readFile(worker));
      const files = [];
      for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (entry.isFile() && entry.name !== 'sw.js') files.push(relative(fileURLToPath(dir), join(entry.parentPath, entry.name)));
      }
      files.sort();
      for (const file of files) hash.update(await readFile(new URL(file, dir)));
      const paths = files.map(file => (file === 'index.html' ? './' : file.replaceAll('\\', '/')));
      const lines = [`const FILES = ${JSON.stringify(paths)};`, `const VERSION = '${hash.digest('hex').slice(0, 16)}';`];
      await writeFile(worker, `${lines.join('\n')}\n${await readFile(worker, 'utf8')}`);
    },
  },
};

const internalGuide = {
  name: 'internal-guide',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      const entrypoint = new URL('src/dev/guide.astro', import.meta.url);
      if (command !== 'dev' || !existsSync(entrypoint)) return;
      injectRoute({ pattern: '/guide', entrypoint });
    },
  },
};

/* Passed in directly, because `astro preview` ignores Vite plugins. */
const certificate = await getCertificate(fileURLToPath(new URL('node_modules/.vite/basic-ssl', import.meta.url)));
const https = { cert: certificate, key: certificate };

export default defineConfig({
  base: '/framefall/',
  devToolbar: { enabled: false },
  integrations: [offlineFiles, internalGuide],
  vite: {
    server: { https },
    preview: { https },
    worker: { format: 'es' },
    /* Found late otherwise, which reloads the page during the first transfer. */
    optimizeDeps: { include: ['uqr', 'zxing-wasm/reader'] },
  },
});
