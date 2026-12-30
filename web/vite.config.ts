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
          // Keep shared helpers independent of the library chunks.
          if (id.includes('commonjsHelpers')) return 'module-helpers';
          if (id.includes('/node_modules/three/build/')) return 'three';
          // The icon catalogue changes independently from the world simulation.
          // Share React with the entry without pulling these illustrations into it.
          if (/\/node_modules\/(?:react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/\/src\/world\/ui\/(?:VoyageIcon|AtlasMark|SpeciesPortrait|ItemArt)\.tsx$/.test(id)) return 'field-art';
          if (/\/src\/world\/ui\/(?:atlasBrush|menuTaps|playInput|useTouchAction)\.ts$/.test(id)) return 'field-art';
          // The animation solvers share Three.js math and no world state.
          // Keep these stable when adding new controls to the world page.
          if (/\/src\/world\/nodes\/(?:BossMotion|FlightSeat|hdMotion|hdAirPose|hdPetForm|partner(?:Actions|Contact|Reach|Reactions|Signal)|shorePartner|visitorShore|CompanionRoam|saddleDrape)\.ts$/.test(id)) return 'character-motion';
          // Cloth and the traveller also sample wind and flight dynamics from
          // landscape. The reusable pose solvers must not import that chunk.
          if (/\/src\/world\/nodes\/(?:hdTraveller|travelCloth|flightWake)\.ts$/.test(id)) return 'landscape';
          if (/\/src\/world\/combat\/(?:ActionEffects|FieldCamera|fieldFormation|fieldSurface)\.ts$/.test(id)) return 'character-motion';
          const name = /\/(boss|pets|familiars)\.mesh\.json/.exec(id)?.[1];
          if (name) return 'art-' + name;
          // Pin shared dependencies before moving their consumers. Otherwise
          // Rollup can assign them to whichever manual chunk it visits first.
          if (id.endsWith('/three/examples/jsm/utils/BufferGeometryUtils.js')) return 'landscape';
          if (/\/src\/(?:scene3d\/shared\/studioKit|world\/nodes\/ruinCraft)\.ts$/.test(id)) return 'landscape';
          if (/\/src\/world\/graph\/(?:worldContent|outerRanges|riverGorges|cityGuide|forageSites|skyCapital|gorgeHydraulics|expeditionLayout|windReach)\.ts$/.test(id)) return 'landscape';
          const file = id.split('/src/world/render/')[1];
          if (!file || file.includes('.worker')) return;
          // The hidden event's architecture is fetched only beyond its invitation.
          if (/^rosePalace(?:Data)?\.ts$/.test(file)) return 'rose-palace';
          // Terrain sampling uses the same parcel plans and surfaces as the city.
          if (/^(?:townPlan|townSolids|royalParcels|royalClearance|royalSurface)\.ts$/.test(file)) return 'landscape';
          if (/^(?:RoyalCity|HighCastle|MarketTown|MerchantStalls|royal[A-Z]|townhouseCraft|town[A-Z]|springTrail)/.test(file)) return 'city-art';
          // Reuse the existing WorldPage art request for the route's scenery.
          // Landscape owns the shared terrain and shaders and never imports it.
          if (/^(?:GrandWorldLandmarks|AdventureCommons|CrownHorizon|FrontierLandmarks|waysideWonders|explorationTrails|trailStops|trailVisits|trailVignettes|frontier(?:Craft|Crags|Roofs|Tide|Uplands))\.ts$/.test(file)) return 'city-art';
          if (/^(?:SkyCapital|skyCapital|skyHall|skyTrailBeacons|WindCity|lodge(?:Room|Joinery)|castleTrim|citadelHeraldry|strongholdHalls|crown(?:Fireworks|Architecture))/.test(file)) return 'city-art';
          if (/^(?:StreetMargins|street(?:Crowd|Figures)|villageTrades|market(?:Architecture|Clock|Houses|Joinery|Ornament|Stalls)|parkCraft|hillsideCraft)/.test(file)) return 'city-art';
          if (/^(?:Gorge|RiverCascades|RiparianDetails|lake|harbor(?:Ranges|Timber)|grotto|tide|dawn|ExpeditionVistas|sunlitEscarpment|ForageWorld)/.test(file)) return 'city-art';
          if (/^(?:caveSeams|campSurfaceProfiles|HallSignals|campGarden|mountainRidge|CampPaving|galleonHull|treeSanctuary|gardenQuarters|FarRanges|mirrorBasin|watersideLife|cosmos|scifiEnvironment|environment)/.test(file)) return 'city-art';
          if (/^painterly\/(?:city(?:Lindens|Planters)|camp|lodge|rose|brazierFire|cherry|rainOak|seaSwifts|windStone)/.test(file)) return 'city-art';
          // These scenes share the landscape shaders and belong with the
          // ranges assembled on the main thread.
          if (/^(?:portalStone|glacierIce|polarReach|southernCays|silkPagoda|CliffFlocks|cliffRoutes|cavernStone|SanctuaryPortals|SecretWorld|SecretCelebration)\.ts$/.test(file)) return 'city-art';
          if (/^painterly\/(?:cliffBirds|silkCherry|sunsetMaple|islandTrees|polarFirPaint)\.ts$/.test(file)) return 'city-art';
          // Controllers depend on application state and stay with the route.
          if (/^(?:Settlements|districtCache|districtPacket|GroundTravelController|SanctuaryStage|frontier[A-Z])/.test(file)) return;
          return 'landscape';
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
