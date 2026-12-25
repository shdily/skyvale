#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Reachability gate for the Qinglan Chronicles Godot 4.8 port.

WHY THIS EXISTS
---------------
The project's own gate (``tools/perf_gate/run_phase2_gate.ps1``) verifies
compilation, unit tests, performance budgets, screenshots and APK signing.
None of those prove a ported module is actually *reachable by a player*:

* Unit tests call kernels via ``load()`` + ``.call()``, which bypasses the
  ``Main`` scene tree entirely. A module with zero call sites still passes.
* A screenshot only covers the camera positions it frames.
* Compilation succeeds for orphan code just as well as for wired code.

This script closes that gap by building the in-project reference graph and
walking it from the two real entry points (``scenes/Main.gd`` and the world
generation chain). Anything unreachable from both is reported as an ORPHAN.

Usage
-----
    python tools/verify_reachability.py            # report only
    python tools/verify_reachability.py --gate     # exit 1 if orphans remain

Notes
-----
* ``tests/run_core_tests.gd`` and any ``_probe`` scratch script are excluded
  from the graph: a test reference does not make a module player-reachable.
* ``ORPHAN_ALLOWLIST`` holds modules that are legitimately unreachable. Every
  entry must carry a reason; an unexplained allowlist entry is itself a failure.
"""

from __future__ import annotations

import argparse
import os
import re
import sys

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME_DIR = os.path.join(REPO_ROOT, "godot")

# Files whose references do NOT count as player reachability.
GRAPH_EXCLUDES = ("run_core_tests.gd", "_probe")

# Entry points a player can actually reach.
ENTRY_POINTS = ("Main", "WorldChunk", "WorldLandmarksPhase5B")

# Modules that are intentionally unreachable. Each entry needs a reason.
ORPHAN_ALLOWLIST = {
    # The Voronoi kernel already lives, line-for-line, in
    # shaders/painterly_air.gdshaderinc and is included by five shaders.
    # This .gd file is a redundant constant export, not a live module.
    "PainterlyCells": "cells3 already implemented in painterly_air.gdshaderinc",
    # Source handheld.ts is a device probe (coarse pointer / small screen),
    # not a shader. A native mobile build is inherently a handheld device.
    "PainterlyHandheld": "source is a device probe; N/A on native mobile",
    # Source receptiveField.ts has zero call sites (team-lead verified: only
    # the file itself matches a repo-wide grep). The CNN 3D scene already
    # carries the receptive-field teaching beat with its own fixed 3x3 frame
    # (world/lab/CnnLabScene.gd _receptive_frame), so this general
    # stride/padding primitive is kept for future reuse, not player-facing.
    "ReceptiveField": "source-side unused; CNN scene carries its own 3x3 field highlight",
    # Source HabitatProps.ts (seedChimes/rainCanopy/windDial, consumed by
    # CompanionFieldSites.ts) is carried inline, 1:1 with source line refs, by
    # the reachable habitat scene builder world/HabitatEcology.gd:
    #   chimes  -> :516-535 (3-bell brass arch, swaying AnimatedPropPart bells)
    #   canopy  -> :542-551 ("HabitatProps.ts:78-97" leaf parasol)
    #   dial    -> :584-601 ("HabitatProps.ts:99-121" quadrant + WindDialArrow)
    # The standalone file is a redundant parallel impl (unit-tested at
    # run_core_tests.gd:3148-3154), verdict confirmed by lab-pages 2026-12.
    "HabitatProps": "carried inline 1:1 by HabitatEcology.gd:516/542/584; standalone file is redundant",
}


def collect_scripts() -> tuple[dict[str, str], dict[str, str]]:
    """Return (names -> path, path -> canonical display name).

    A GDScript can be referenced by its file name OR by its ``class_name``, and
    the two may differ: ``world/lab/StudioKit.gd`` declares ``class_name
    LabStudioKit`` and is genuinely called as ``LabStudioKit...``. Indexing the
    graph by file name alone produced a false orphan for it.

    Every referenceable spelling is registered in ``names`` (so pattern matching
    finds real call sites), while ``display`` maps each path to one canonical
    label used for reporting and de-duplication.
    """
    names: dict[str, str] = {}
    display: dict[str, str] = {}
    for root, dirs, filenames in os.walk(GAME_DIR):
        dirs[:] = [d for d in dirs if d != ".godot"]
        for filename in filenames:
            if not filename.endswith(".gd"):
                continue
            path = os.path.join(root, filename).replace("\\", "/")
            if any(marker in path for marker in GRAPH_EXCLUDES):
                continue
            file_key = filename[:-3]
            class_name = ""
            try:
                with open(path, encoding="utf-8", errors="ignore") as handle:
                    for line in handle:
                        if line.startswith("class_name "):
                            class_name = line[len("class_name "):].strip()
                            break
            except OSError:
                pass
            names[file_key] = path
            if class_name:
                names[class_name] = path
            display[path] = class_name or file_key
    return names, display


def strip_comments(source: str) -> str:
    """Remove GDScript ``#`` comments before scanning for references.

    A mention inside a comment is documentation, not a call site. Counting it
    produced false negatives: ``HarborWaterSystem`` is never instantiated
    anywhere, yet it looked reachable because ``GameData.gd`` and
    ``PlanarReflectionRig.gd`` only *mention* it in ``#`` prose.
    """
    out: list[str] = []
    for line in source.splitlines():
        # Crude but sufficient: GDScript has no block comments and no raw
        # string literals spanning lines here, so a '#' always starts a comment.
        idx = line.find("#")
        out.append(line if idx < 0 else line[:idx])
    return "\n".join(out)


def build_graph(scripts: dict[str, str]) -> dict[str, set[str]]:
    """Edge A -> B when A's source mentions class B as a whole word.

    Comment lines are stripped first so that prose mentions do not count as
    real references.
    """
    graph: dict[str, set[str]] = {name: set() for name in scripts}
    patterns = {
        name: re.compile(r"\b" + re.escape(name) + r"\b") for name in scripts
    }
    for name, path in scripts.items():
        try:
            with open(path, encoding="utf-8", errors="ignore") as handle:
                source = strip_comments(handle.read())
        except OSError:
            continue
        for other in scripts:
            if other != name and patterns[other].search(source):
                graph[name].add(other)
    return graph


def reachable(graph: dict[str, set[str]], entries: tuple[str, ...]) -> set[str]:
    seen: set[str] = set()
    stack = [e for e in entries if e in graph]
    while stack:
        current = stack.pop()
        if current in seen:
            continue
        seen.add(current)
        for nxt in graph[current]:
            if nxt not in seen:
                stack.append(nxt)
    return seen


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--gate",
        action="store_true",
        help="exit 1 when unexplained orphans remain",
    )
    args = parser.parse_args()

    names, display = collect_scripts()
    if not names:
        print("ERROR: no .gd files found under %s" % GAME_DIR)
        return 2

    graph = build_graph(names)
    reached = reachable(graph, ENTRY_POINTS)

    # Report per script path. A file indexed under both its file name and its
    # class_name must be counted once, and counts as reachable if *either*
    # spelling is reached.
    spellings: dict[str, list[str]] = {}
    for name, path in names.items():
        spellings.setdefault(path, []).append(name)

    orphan_paths = sorted(
        path for path, aliases in spellings.items()
        if not any(a in reached for a in aliases)
    )

    def allow_reason(path: str) -> str | None:
        for alias in spellings.get(path, []):
            if alias in ORPHAN_ALLOWLIST:
                return ORPHAN_ALLOWLIST[alias]
        return None

    explained = [p for p in orphan_paths if allow_reason(p)]
    unexplained = [p for p in orphan_paths if allow_reason(p) is None]
    total = len(spellings)

    print("=" * 68)
    print(" Qinglan Chronicles - Player Reachability Gate")
    print("=" * 68)
    print(" scripts scanned        : %d" % total)
    print(" entry points           : %s" % ", ".join(ENTRY_POINTS))
    print(" reachable by player    : %d" % (total - len(orphan_paths)))
    print(" orphaned               : %d" % len(orphan_paths))
    print("   allowlisted          : %d" % len(explained))
    print("   unexplained          : %d  <-- must be 0" % len(unexplained))

    if explained:
        print("\n-- allowlisted (expected) --")
        for path in explained:
            print("   %-30s %s" % (display[path], allow_reason(path)))

    if unexplained:
        print("\n-- UNEXPLAINED ORPHANS (player cannot reach these) --")
        for path in unexplained:
            print("   %-30s %s" % (display[path], path.replace(GAME_DIR + "/", "")))

    coverage = 100.0 * (total - len(orphan_paths)) / max(1, total - len(explained))
    print("\n reachability (excl. allowlist): %.1f%%" % coverage)

    if args.gate:
        if unexplained:
            print("\nGATE: FAIL - %d unexplained orphan(s)" % len(unexplained))
            return 1
        print("\nGATE: PASS - every script is player-reachable or allowlisted")
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())