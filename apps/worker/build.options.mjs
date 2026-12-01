// Shared by build.mjs and the bundle test, so the test bundles exactly like production.
export const options = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // node-fetch (inside grammY) checks signal.constructor.name === 'AbortSignal'; renaming breaks every API call.
  keepNames: true,
  external: ['pg-native'],
  banner: {
    js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
  },
};
