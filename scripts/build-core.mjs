// Збирає ядро (src/core/main.js + логіка з src/) в один файл для прихованого вікна: src/ui/core.bundle.js
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const empty = at('../src/core/shims/empty.js');

// У застосунку Object.prototype заморожено (tauri.conf.json → freezePrototype), тож «X.prototype.toString = …» у pdf-lib
// кидало б помилку. Спершу створюється власна властивість, тоді присвоєння дозволене.
const frozenSafe = {
  name: 'frozen-safe',
  setup(b) {
    b.onLoad({ filter: /node_modules[\\/](?:@pdf-lib|pdf-lib|pako|tslib)[\\/].*\.js$/ }, async ({ path }) => {
      const src = await readFile(path, 'utf8');
      const out = src.replace(/\b(\w+)\.prototype\.(toString|valueOf|toLocaleString|hasOwnProperty)\s*=(?!=)/g,
        "Object.defineProperty($1.prototype, '$2', { value: undefined, writable: true, configurable: true }).$2 =");
      return { contents: out, loader: 'js' };
    });
  },
};

await build({
  entryPoints: [at('../src/core/main.js')],
  outfile: at('../src/ui/core.bundle.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome120',
  charset: 'utf8',
  legalComments: 'none',
  minify: process.argv.includes('--minify'),
  inject: [at('../src/core/shims/buffer-global.js')],
  alias: {
    fs: at('../src/core/shims/fs.js'),
    path: at('../src/core/shims/path.js'),
    crypto: at('../src/core/shims/crypto.js'),
    os: empty, http: empty, child_process: empty, electron: empty,
  },
  plugins: [frozenSafe],
  logLevel: 'warning',
});
