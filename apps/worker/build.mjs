import { build } from 'esbuild';
import { options } from './build.options.mjs';

// Workspace packages export TS source, so everything is bundled; pg-native is pg's optional addon.
await build({
  ...options,
  entryPoints: ['src/index.ts', 'src/cli.ts'],
  outdir: 'dist',
});
