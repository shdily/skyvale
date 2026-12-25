"""
Qinglan Chronicles (晴岚物语) - Phase 2 Blender 5.3 Stylized 3D Asset Pipeline
Generates ALL 28 handcrafted, hand-painted UV-textured glTF 2.0 (.glb) assets:
  - Hero & Enemies (3): hero_adventurer, enemy_slime, boss_rockbear
  - All 13 Original Companions (13): pet_foundation, pet_echo, pet_moss,
      pet_kite, pet_mirror, pet_tide, pet_seedbell, pet_shale, pet_swift,
      pet_cavern_spark, pet_foam_fin, pet_prism_moth, pet_astral_echo
  - Upgraded Foliage & Town Kits (7): kit_tree_broadleaf, kit_tree_pine,
      kit_tree_cherry, kit_town_house, kit_harbor_lamp, kit_sailboat,
      kit_knowledge_pedestal
  - New Phase 2 Modular Kits (5): kit_castle_arch, kit_castle_tower,
      kit_interior_furniture, kit_crystal_cluster, kit_sanctuary_gate

Usage:
  blender --background --python tools/blender_pipeline.py
  blender --background --python tools/blender_pipeline.py -- --only hero_adventurer,pet_kite
  blender --background --python tools/blender_pipeline.py -- --manifest-json path/to/manifest.json
"""

import bpy
import os
import sys
import json

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from asset_builders.mesh_core import OUTPUT_DIR
from asset_builders.hero_and_core_pets import (
    build_hero_adventurer,
    build_pet_foundation,
    build_pet_echo,
    build_pet_moss,
    build_enemy_slime,
    build_boss_rockbear,
)
from asset_builders.companions_overworld import (
    build_pet_kite,
    build_pet_mirror,
    build_pet_tide,
    build_pet_seedbell,
    build_pet_shale,
    build_pet_swift,
)
from asset_builders.companions_sanctuary import (
    build_pet_cavern_spark,
    build_pet_foam_fin,
    build_pet_prism_moth,
    build_pet_astral_echo,
)
from asset_builders.kits_foliage_and_town import (
    build_kit_tree_broadleaf,
    build_kit_tree_pine,
    build_kit_tree_cherry,
    build_kit_town_house,
    build_kit_harbor_lamp,
    build_kit_sailboat,
    build_kit_knowledge_pedestal,
)
from asset_builders.kits_modular_phase2 import (
    build_kit_castle_arch,
    build_kit_castle_tower,
    build_kit_interior_furniture,
    build_kit_crystal_cluster,
    build_kit_sanctuary_gate,
    build_kit_pier_segment,
)
from asset_builders.kits_sanctuary_phase3 import (
    build_kit_brazier,
    build_kit_gothic_arch,
    build_kit_sun_gate,
)
from asset_builders.kits_town_phase5a import (
    build_kit_fountain,
    build_kit_market_stall,
    build_kit_town_bench,
    build_kit_wall_sconce,
)
from asset_builders.npc_villager import build_npc_villager

BUILDERS = [
    # Hero, NPC & Enemies (4)
    ("hero_adventurer", build_hero_adventurer),
    ("npc_villager", build_npc_villager),
    ("enemy_slime", build_enemy_slime),
    ("boss_rockbear", build_boss_rockbear),
    # Core 3 Companions (3)
    ("pet_foundation", build_pet_foundation),
    ("pet_echo", build_pet_echo),
    ("pet_moss", build_pet_moss),
    # Overworld & Habitat Companions (6)
    ("pet_kite", build_pet_kite),
    ("pet_mirror", build_pet_mirror),
    ("pet_tide", build_pet_tide),
    ("pet_seedbell", build_pet_seedbell),
    ("pet_shale", build_pet_shale),
    ("pet_swift", build_pet_swift),
    # Secret Sanctuary Companions (4)
    ("pet_cavern_spark", build_pet_cavern_spark),
    ("pet_foam_fin", build_pet_foam_fin),
    ("pet_prism_moth", build_pet_prism_moth),
    ("pet_astral_echo", build_pet_astral_echo),
    # Upgraded Foliage & Town Kits (7)
    ("kit_tree_broadleaf", build_kit_tree_broadleaf),
    ("kit_tree_pine", build_kit_tree_pine),
    ("kit_tree_cherry", build_kit_tree_cherry),
    ("kit_town_house", build_kit_town_house),
    ("kit_harbor_lamp", build_kit_harbor_lamp),
    ("kit_sailboat", build_kit_sailboat),
    ("kit_knowledge_pedestal", build_kit_knowledge_pedestal),
    # New Phase 2 Modular Kits (6)
    ("kit_castle_arch", build_kit_castle_arch),
    ("kit_castle_tower", build_kit_castle_tower),
    ("kit_interior_furniture", build_kit_interior_furniture),
    ("kit_crystal_cluster", build_kit_crystal_cluster),
    ("kit_sanctuary_gate", build_kit_sanctuary_gate),
    ("kit_pier_segment", build_kit_pier_segment),
    # Phase 3 Sanctuary Architectural Kits (3)
    ("kit_brazier", build_kit_brazier),
    ("kit_gothic_arch", build_kit_gothic_arch),
    ("kit_sun_gate", build_kit_sun_gate),
    # Phase 5A Town Plaza & Castle Interior Props (4)
    ("kit_fountain", build_kit_fountain),
    ("kit_market_stall", build_kit_market_stall),
    ("kit_town_bench", build_kit_town_bench),
    ("kit_wall_sconce", build_kit_wall_sconce),
]


def main():
    argv = sys.argv
    only_filter = None
    manifest_out = None
    if "--" in argv:
        extra = argv[argv.index("--") + 1 :]
        if "--only" in extra:
            idx = extra.index("--only")
            if idx + 1 < len(extra):
                only_filter = set(extra[idx + 1].split(","))
        if "--manifest-json" in extra:
            idx = extra.index("--manifest-json")
            if idx + 1 < len(extra):
                manifest_out = extra[idx + 1]

    results = []
    print("=" * 96)
    print(f"Qinglan Chronicles Phase 2 Blender {bpy.app.version_string} Stylized Asset Pipeline")
    print(f"Output Directory: {OUTPUT_DIR}")
    print("=" * 96)

    for name, fn in BUILDERS:
        if only_filter and name not in only_filter:
            continue
        info = fn()
        results.append(info)
        anims_str = ", ".join(info["animations"]) if info["animations"] else "(static)"
        print(
            f"[OK] {info['file']:<28} | {info['tris']:>5} tris | {info['mats']:>2} mats | "
            f"{info['textures']:>2} tex | {info['bones']:>2} bones | {info['size_kb']:>6.1f} KB | {anims_str}"
        )

    if manifest_out:
        os.makedirs(os.path.dirname(os.path.abspath(manifest_out)), exist_ok=True)
        with open(manifest_out, "w", encoding="utf-8") as mf:
            json.dump(results, mf, indent=2, ensure_ascii=False)

    print("=" * 96)
    print(f"Generated {len(results)} / {len(only_filter) if only_filter else len(BUILDERS)} GLB assets with 0 errors.")
    print("=" * 96)


if __name__ == "__main__":
    main()
