<div align="center">

# Skyvale · 苍岚之境｜御风群岛与灵契纪行

**Meet your first spirit in a field of wildflowers. Fly together to a city above the clouds.**

[简体中文](./README.zh-CN.md) · [Quick start](#quick-start) · [Companions and combat](#companions-and-combat) · [Island guide](#island-guide) · [Controls](#controls)

</div>

![A traveller and companion above the harbour](./docs/showcase/web/01-tidewatch.webp)

> **HD gameplay gallery** · All 24 screenshots come from the HD build. The open-source game uses its original character and creature models. The HD model pack is separate and is not included in this repository.

Skyvale is an open-source 3D action RPG set on a chain of islands. Start in Dawn Meadow, find wild spirits and build a team to take on the trial courts and their rivals. Between fights you can share a piece of fruit with your companion, run a parcel across town or watch the sails turn red at sunset.

| A red cape above the harbour | A blue companion by the harbour |
| :---: | :---: |
| ![A red cape above the harbour](./docs/showcase/web/17-windward.webp) | ![A blue companion by the harbour](./docs/showcase/web/18-harbour-paws.webp) |

## Quick start

Use a WebGL 2 browser and Node.js 22. From the repository root, run these commands.

```sh
cd web
npm ci
npm run dev
```

Open the address printed by Vite to enter the game. The interface is in Chinese. These shortcuts use the default port.

| Local link | Where to begin |
| --- | --- |
| [Start your adventure](http://127.0.0.1:5173/) | Follow the story, unlock regions, catch wild spirits and level up your team. |
| [Explore freely](http://127.0.0.1:5173/?playtest=1#/world) | Start with open gates to visit towns, try flying and scout different regions. |

No account is required. Your browser keeps separate saves for the adventure and the open-gate playtest. To resume, use the same browser profile, site and port. Clearing site data removes local saves.

## Companions and combat

| A traveller in the market | Butterfly wings in the wildflowers |
| :---: | :---: |
| ![A traveller in the market](./docs/showcase/web/19-town-portrait.webp) | ![Butterfly wings in the wildflowers](./docs/showcase/web/20-grove-spirit.webp) |

On level ground, open 旅行行囊 → 伙伴, choose a bonded companion, then tap 设为同行 and 互动. Offer fruit, pet your companion, try a high-five or cheer them on.

| A high-five with a companion | Sharing fruit in the wildflowers |
| :---: | :---: |
| ![A high-five with a companion](./docs/showcase/web/14-companion.webp) | ![Sharing fruit in the wildflowers](./docs/showcase/web/15-orchard-treat.webp) |

- **Find a companion.** Which of the 87 wild species you encounter depends on habitat, time and weather. Come back to the same lakeshore after nightfall to see who else is out.
- **Watch for an opening.** Dodge as an attack lands, then chain hits to break your opponent’s guard. Hits, guard breaks and perfect dodges build energy. Each fighter keeps their own pool when you switch. Once the cooldown ends, press `3` to spend 75 energy on a Resonance Art.
- **Build your team.** Level up, track down evolution tokens or arrange an exchange with 蓝靛 at the dye works. Test your party in eight trial courts, four sanctuaries and three boss fights.

[Companion guide](./docs/progress/fusion.md) · [Wild habitats](./docs/contracts/names.md#野外出没地) · [Recipes](./docs/contracts/names.md#药剂台配方)

| A traveller on the snow trail | A ray-shaped spirit over the lakeshore |
| :---: | :---: |
| ![A traveller on the snow trail](./docs/showcase/web/21-snow-scout.webp) | ![A ray-shaped spirit over the lakeshore](./docs/showcase/web/22-tide-pool.webp) |

## Island guide

### Your first day in Dawn Meadow

| The first steps across the meadow | Red trees and a waterfall at Mirror Lake |
| :---: | :---: |
| ![The first steps across the meadow](./docs/showcase/web/02-meadow.webp) | ![Red trees and a waterfall at Mirror Lake](./docs/showcase/web/03-lake.webp) |

Walk about ten metres northeast from the map marker for 朝岚花坡. Look for a glint in the grass and choose 折光寻虹 to line up the light from the prism. For another puzzle, open the stamp book (奇遇集章册) in your pack (旅行行囊) and track a missing stamp.

**Brew a healing potion.** From the meadow marker walk six metres south for a dew leaf (露凝叶), then eleven metres southwest for a honeyfruit (阳蜜果). Open 旅行行囊 → 伙伴中心 → 商店 → 药剂台 and mix one of each. The resulting potion restores 30% of a conscious fighter’s maximum health.

### Follow the river into town

| Golden hour on the hillside | The waterwheel by the stream |
| :---: | :---: |
| ![Golden hour on the hillside](./docs/showcase/web/04-golden-grove.webp) | ![The waterwheel by the stream](./docs/showcase/web/05-mill.webp) |

Enter Homeward Market (归帆集) from the east. Look for 禾音 at the post station and accept 长街急件. Pick up the mailbag and follow the gold rings to the west market. At the shop, sell surplus materials and buy the last ingredients for your next expedition.

| A walk through the market stalls | The towers and dome of the capital |
| :---: | :---: |
| ![A walk through the market stalls](./docs/showcase/web/06-market.webp) | ![The towers and dome of the capital](./docs/showcase/web/07-capital.webp) |

Homeward Market and Cloud Crown (云冠王城) have 62 residents and 12 commissions between them. Six pay out daily and the rest reward you once. In the capital, try the flight course at the falconry or circle around to the south side of the fountain to guide a fish through a hoop.

### Blossom paths and snowy peaks

| Blossoms beside the coastal pagoda | Companions on the snow trail |
| :---: | :---: |
| ![Blossoms beside the coastal pagoda](./docs/showcase/web/08-pagoda.webp) | ![Companions on the snow trail](./docs/showcase/web/09-fir-trail.webp) |

Walk eighteen metres north of 绯霞塔. On the west side of the path, start on the flower where the butterfly lands. Visit each bloom once, moving horizontally or vertically. In the snowfields, walk eighteen metres south from 云鲸峡. Play four beats on the wind chimes, then look for the whale.

| A sky whale beneath the aurora | Skimming the dunes at speed |
| :---: | :---: |
| ![A sky whale beneath the aurora](./docs/showcase/web/10-whale.webp) | ![Skimming the dunes at speed](./docs/showcase/web/11-dunes.webp) |

### Cross the clouds at 780 metres

Step into the wind ring outside the east tower at 云帆驿 and choose 乘风上行. The current lifts you to 乘云渡, 720 metres above sea level. Follow the gold-edged bridges across 翡翠屿 and 悬泉花园, then head south for 天空之城. Visit the centre of each island to unlock a return trip.

| Sunset on the sky bridge | The hanging vines of the sky garden |
| :---: | :---: |
| ![Sunset on the sky bridge](./docs/showcase/web/12-cloud-bridge.webp) | ![The hanging vines of the sky garden](./docs/showcase/web/13-sky-garden.webp) |

| A traveller and a bird on the cloud bridge | A gentle touch on the hillside |
| :---: | :---: |
| ![A traveller and a bird on the cloud bridge](./docs/showcase/web/23-island-wind.webp) | ![A gentle touch on the hillside](./docs/showcase/web/24-gentle-touch.webp) |

The seven ground regions and the sky islands hold 48 discoveries, 42 treasures and 49 gathering spots. [Eight short walks](./docs/world-walks.zh-CN.md) lists starting points, directions and distances in Chinese.

## Controls

![Landscape touch controls at the market gate](./docs/showcase/web/16-touch.webp)

On a phone, turn to landscape, steer with your left thumb, swipe on the right to turn the camera and pinch to zoom. Combat controls support left- and right-handed layouts, 110% and 120% button sizes and high contrast. Tap the flight boost once to lock it on and again to release it.

| Activity | Default keyboard and mouse controls |
| --- | --- |
| Explore | `W A S D` or arrows to move, drag to look, scroll to zoom, `Shift` to sprint, `J` to jump, `Q` to dodge |
| Travel | `F` to interact, `R` to ride, `E` for your companion’s ability, `M` for the map, `P` for photo mode |
| Fly | Bring a companion with 乘风飞行. Use `E` to take off or land, `Shift` to boost, Space to climb, `Q` or `Ctrl` to dive |
| Fight | Hold `J` or left-click to chain attacks, Space or right-click to dodge, `1`–`7` for skills, `Q` to switch, `R` for potions, `Esc` to pause |

Landscapes and portraits come from the game camera. We used built-in controls for positioning and framing, and prepared saves for some shots. Flight, interactions and touch controls show the live interface. The phone view uses Chrome touch emulation. Open an image for the full view or see the [capture log](./docs/showcase/MANIFEST.md) for locations and build details.

## Build and contribute

The Web game uses Three.js, React, TypeScript and Vite. In `web/`, run `npm run build` to create `dist/`, then `npm run preview` to play locally. For a phone on the same local network, run `npm run play:lan` after building and open the address it prints.

- **Checks** — Run `npm run typecheck` and verify the public build with `npm run verify:oss`. See the [Web regression guide](./web/scripts/qa/regression/README.md).
- **Contribute** — [Contributing guide](./CONTRIBUTING.md) · [Code of conduct](./CODE_OF_CONDUCT.md) · [Report an issue](https://github.com/shdily/skyvale/issues)
- **Licensing** — Original code uses the [MIT license](./LICENSE). See the [notice](./NOTICE.md), [art credits](./web/assets/CREDITS.md) and [third-party notices](./THIRD-PARTY-NOTICES.md) for asset terms.
