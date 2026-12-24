import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Packs the public site into one HTML file that opens with a double click:
 * npx vite build --config standalone/vite.config.ts
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const site = 'https://kivuno.vercel.app/';
const types: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
};

/** A file on disk has no server, so page addresses, art and accounts come from this folder. */
function offline(): Plugin {
  return {
    name: 'kivuno-offline',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (/\/embedded-wallet$/.test(id) && importer) return path.join(here, 'wallet.ts');
    },
    async load(id) {
      if (!id.startsWith('\0art:')) return;
      const file = id.slice(5);
      const data = await readFile(path.join(root, 'public', file));
      return `export default ${JSON.stringify(`data:${types[path.extname(file)]};base64,${data.toString('base64')}`)}`;
    },
    async transform(code, id) {
      const file = id.split('?')[0].replaceAll('\\', '/');
      if (!file.includes('/src/') || file.includes('/node_modules/')) return;
      if (file.endsWith('.css')) {
        for (const [match, art] of [...code.matchAll(/url\('(\/art\/[^']+)'\)/g)]) {
          const data = await readFile(path.join(root, 'public', art));
          code = code.replace(
            match,
            `url('data:${types[path.extname(art)]};base64,${data.toString('base64')}')`,
          );
        }
        return { code, map: null };
      }
      if (!/\.tsx?$/.test(file)) return;
      const imports: string[] = [];
      const art = (name: string) => {
        imports.push(`import art${imports.length} from 'virtual:art:${name}';`);
        return `art${imports.length - 1}`;
      };
      code = code
        .replace(
          /=(["'])(\/(?:art\/[\w/-]+|kivuno)\.(?:webp|glb|svg))\1/g,
          (_, _quote, name) => `={${art(name)}}`,
        )
        .replace(/'(\/art\/[\w/-]+\.(?:webp|glb))'/g, (_, name) => art(name))
        .replace(/(["'`])\/art\/agents\/\$\{([\w.]+)\}\.webp`/g, (_, _quote, key) => {
          const all = ['ari', 'nova', 'sol', 'sade'].map(
            (agent) => `${agent}: ${art(`/art/agents/${agent}.webp`)}`,
          );
          return `({ ${all.join(', ')} } as Record<string, string>)[${key}]`;
        })
        .replace(/(?<![\w$.'"/-])(?:window\.)?location(?=[.)])/g, 'kivunoPlace')
        .replace(/(?:window\.)?history\.(push|replace)State\(/g, 'kivunoPlace.$1State(');
      // Nothing reaches the network here, so the receipt must not claim that it did.
      code = code.replace("'Recorded on Fuji'", "'Sample purchase done'");
      return { code: imports.join('') + code, map: null };
    },
  };
}
function virtualArt(): Plugin {
  return {
    name: 'kivuno-art',
    enforce: 'pre',
    resolveId: (id) => (id.startsWith('virtual:art:') ? '\0art:' + id.slice(12) : undefined),
  };
}
function oneFile(): Plugin {
  return {
    name: 'kivuno-one-file',
    enforce: 'post',
    async generateBundle(_, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') throw new Error('The page was not built.');
      let html = String(page.source).replace(
        /<(script|link)[^>]*(src|href)="[^"]*assets[^>]*>(<\/script>)?/g,
        '',
      );
      const icon = (await readFile(path.join(root, 'public/kivuno.svg'))).toString('base64');
      html = html.replace(
        '</head>',
        `<link rel="icon" href="data:image/svg+xml;base64,${icon}"></head>`,
      );
      let style = '';
      let script = '';
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type === 'chunk') script += item.code.replaceAll('__VITE_PRELOAD__', 'void 0');
        else if (name.endsWith('.css')) style += item.source;
        else if (name !== 'index.html') throw new Error('Not packed: ' + name);
        if (name !== 'index.html') delete bundle[name];
      }
      html = html
        .replace(
          '</head>',
          () => `<style>${style.replaceAll('</style', '<\\/style')}</style></head>`,
        )
        .replace(
          '</body>',
          () =>
            `<script type="module">${script.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--')}</script></body>`,
        );
      page.source = html;
    },
  };
}

export default defineConfig({
  root: here,
  publicDir: false,
  define: {
    'import.meta.env.KIVUNO_BANK_DEMO': 'false',
    KIVUNO_SITE: JSON.stringify(site),
  },
  plugins: [virtualArt(), offline(), react(), oneFile()],
  build: {
    outDir: path.join(here, 'release'),
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    modulePreload: false,
    chunkSizeWarningLimit: 20_000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
