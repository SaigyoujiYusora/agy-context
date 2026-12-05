import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { compile as compileTailwind } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'panel-src');
const OUT_DIR = path.join(ROOT, 'sidecars', 'panel');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
const version = String(manifest.version || '1.4.0');

// 1. Pre-compile Tailwind v4 utilities referenced in panel-src/
const twPath = path.join(SRC, 'client', 'styles', 'tailwind.css');
const twSource = fs.readFileSync(twPath, 'utf8');
const compiler = await compileTailwind(twSource, {
  base: path.dirname(twPath),
  onDependency() {}
});
const scanner = new Scanner({
  sources: [{ base: SRC, pattern: '**/*', negated: false }]
});
const candidates = scanner.scan();
const compiledTailwindCss = compiler.build(candidates);

// 2. Virtual browser globals plugin so offline vendor/react*.min.js stays external
const agyResolvePlugin = {
  name: 'agy-native-platform',
  setup(build) {
    // Map react/react-dom to window globals provided by offline vendor scripts
    build.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'agy-global' }));
    build.onResolve({ filter: /^react\/jsx-(dev-)?runtime$/ }, () => ({ path: 'react-jsx', namespace: 'agy-global' }));
    build.onResolve({ filter: /^react-dom(\/client)?$/ }, () => ({ path: 'react-dom', namespace: 'agy-global' }));
    build.onLoad({ filter: /.*/, namespace: 'agy-global' }, (args) => {
      if (args.path === 'react') {
        return {
          contents: `
            const R = globalThis.React;
            export default R;
            export const {
              Component, PureComponent, Fragment, createElement, cloneElement, isValidElement,
              createContext, createRef, forwardRef, memo, lazy, Suspense,
              useState, useEffect, useLayoutEffect, useInsertionEffect, useContext, useReducer,
              useCallback, useMemo, useRef, useImperativeHandle, useDebugValue, useId,
              useTransition, useDeferredValue, useSyncExternalStore, startTransition, Children
            } = R;
          `,
          loader: 'js'
        };
      }
      if (args.path === 'react-jsx') {
        return {
          contents: `
            const R = globalThis.React;
            export const Fragment = R.Fragment;
            export function jsx(type, props, key) {
              if (key !== undefined) {
                const next = Object.assign({}, props, { key });
                return R.createElement(type, next);
              }
              return R.createElement(type, props);
            }
            export const jsxs = jsx;
            export const jsxDEV = jsx;
          `,
          loader: 'js'
        };
      }
      return {
        contents: `
          const RD = globalThis.ReactDOM;
          export default RD;
          export const { createRoot, hydrateRoot, createPortal, flushSync } = RD;
        `,
        loader: 'js'
      };
    });

    // Support ?raw text imports (e.g. icon.svg?raw)
    build.onResolve({ filter: /\?raw$/ }, (args) => {
      const clean = args.path.replace(/\?raw$/, '');
      const abs = path.resolve(args.resolveDir, clean);
      const fallback = path.join(SRC, path.basename(clean));
      return { path: fs.existsSync(abs) ? abs : fallback, namespace: 'agy-raw' };
    });
    build.onLoad({ filter: /.*/, namespace: 'agy-raw' }, (args) => ({
      contents: `export default ${JSON.stringify(fs.readFileSync(args.path, 'utf8'))};`,
      loader: 'js'
    }));

    // Replace tailwind.css source with precompiled Tailwind v4 CSS
    build.onLoad({ filter: /[\\/]tailwind\.css$/ }, () => ({
      contents: compiledTailwindCss,
      loader: 'css'
    }));
  }
};

// 3. Bundle panel-src/main.tsx -> sidecars/panel/panel.bundle.js & panel.bundle.css
const result = await esbuild.build({
  entryPoints: [path.join(SRC, 'main.tsx')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome120'],
  jsx: 'automatic',
  outfile: path.join(OUT_DIR, 'panel.bundle.js'),
  alias: {
    '@deepseek-ai/dsh-client-ui-primitives': path.join(SRC, 'platform', 'primitives.tsx'),
    '@deepseek-ai/dsh-util-workspace-path': path.join(SRC, 'platform', 'workspacePath.ts'),
    'simple-icons': path.join(SRC, 'platform', 'simpleIcons.ts')
  },
  define: {
    'process.env.NODE_ENV': '"production"',
    '__AGY_VERSION__': JSON.stringify(version),
    '__AGY_REPO__': JSON.stringify('https://github.com/SaigyoujiYusora/agy-context')
  },
  plugins: [agyResolvePlugin],
  logLevel: 'info'
});

const jsSize = fs.statSync(path.join(OUT_DIR, 'panel.bundle.js')).size;
const cssSize = fs.statSync(path.join(OUT_DIR, 'panel.bundle.css')).size;

// 4. Assemble self-contained runtime-overlay.js (shared/quota_view.js + panel-src/overlay/runtime-overlay.js)
//    so existing running electron-overlay-loader.cjs instances hot-reload with full quota UI without restarting Antigravity.
const overlaySrcPath = path.join(SRC, 'overlay', 'runtime-overlay.js');
const quotaViewPath = path.join(OUT_DIR, 'shared', 'quota_view.js');
const overlayOutPath = path.join(OUT_DIR, 'runtime-overlay.js');
if (fs.existsSync(overlaySrcPath) && fs.existsSync(quotaViewPath)) {
  const quotaSrc = fs.readFileSync(quotaViewPath, 'utf8').trim();
  const overlaySrc = fs.readFileSync(overlaySrcPath, 'utf8').trim();
  const assembled = `// Generated by scripts/build-panel.mjs from shared/quota_view.js + panel-src/overlay/runtime-overlay.js\n${quotaSrc}\n;\n${overlaySrc}\n`;
  fs.writeFileSync(overlayOutPath, assembled, 'utf8');
}
const overlaySize = fs.existsSync(overlayOutPath) ? fs.statSync(overlayOutPath).size : 0;
console.log(`[build:panel] v${version} OK -> panel.bundle.js (${(jsSize / 1024).toFixed(1)} KB), panel.bundle.css (${(cssSize / 1024).toFixed(1)} KB), runtime-overlay.js (${(overlaySize / 1024).toFixed(1)} KB), errors=${result.errors.length}`);
