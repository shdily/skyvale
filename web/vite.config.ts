import { assetOverlayPlugin } from './scripts/assetOverlayPlugin';
import { adventureGuard } from './scripts/adventureGuard';
import { meshpackPlugin } from './scripts/meshpackPlugin';
import { terrainBake } from './scripts/terrainBake';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // Relative base keeps the build usable from any sub-path, USB stick or intranet mount.
  base: './',
  plugins: [assetOverlayPlugin(), meshpackPlugin(), react(), terrainBake(), adventureGuard()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Three.js is ~1MB minified; keep it its own cacheable chunk so app
        // code updates don't invalidate the big library download.
        manualChunks(id) {
          // React and TensorFlow both use Rollup's CommonJS helpers. Leaving
          // them inside a backend chunk would eagerly pull that backend in.
          if (id.includes('commonjsHelpers')) return 'module-helpers';
          if (id.includes('/node_modules/three/build/')) return 'three';
          if (id.includes('/node_modules/@tensorflow/tfjs-core/')) return 'tf-core';
          if (id.includes('/node_modules/@tensorflow/tfjs-backend-webgl/')) return 'tf-webgl';
          if (id.includes('/node_modules/@tensorflow/tfjs-backend-cpu/')) return 'tf-cpu';
          if (id.includes('/node_modules/@tensorflow/')) return 'tf-learning';
          const name = /\/(boss|pets|familiars)\.mesh\.json/.exec(id)?.[1];
          if (name) return 'art-' + name;
          // Scene controllers and district builders sit above the terrain
          // and materials. Keep them with the route that instantiates them.
          if (/\/src\/world\/render\/(?:RoyalCity|HighCastle|MarketTown|Settlements|districtCache|districtPacket|royal[A-Z]|town[A-Z]|CrownHorizon|AdventureCommons|GroundTravelController|GrandWorldLandmarks|SanctuaryStage|FrontierLandmarks|waysideWonders|explorationTrails)/.test(id)) return;
          if (/\/src\/world\/render\//.test(id) && !id.includes('.worker')) return 'landscape';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: {
      allow: ['..'],
    },
  },
});
