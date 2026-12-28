"""Make a private KTX2 candidate from an existing dual-LOD WebP pack. Never install it.

Python 3.11 + Pillow with WebP, Node 24 + web lockfile, Basis Universal 1.16.3.
npm install --prefix .cache/codec --cache .cache/npm-cache --ignore-scripts --no-audit --no-fund --save-exact basisu@1.16.3
python -B tools/hd_ktx.py --root <checkout> --samples 3
python -B tools/hd_ktx.py --root <checkout> --all
python -B tools/hd_ktx.py --root <checkout> --refine <full-run>
python -B tools/hd_ktx.py --root <checkout> --verify <run>

The input checkout supplies the existing WebP pack and private work/mapping.json.
The tool checkout supplies the validators, pinned Three.js decoder and isolated
.cache/hd-ktx/<run>/{candidate,settings.json,audit.json}. Use --all to verify
the full-pack byte budget. Sampling selects by total WebP texture size.
ETC1S quality order is albedo, ORM, normal. Full mip chains use sRGB albedo
and linear material data. PSNR compares covered level-zero RGB texels after
Three.js Basis-to-RGBA32 transcoding with the source WebP. GPU sizes use the
transcoded payload lengths including all mips. They exclude driver overhead.
The RGBA8 fallback saves no texture RAM.
Refinement creates another full candidate. It first raises ETC1S quality on
affected maps, then compensates individual covered texels whose largest RGB
channel dropped from >30 to <4. All comparisons use the unmodified WebP.
Keep all candidates and local audit files private. Never copy samples into production.
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
import time

from PIL import Image

HERE = Path(__file__).resolve().parent
CACHE = HERE.parent / ".cache"
RUNS = CACHE / "hd-ktx"
WEBP = "EXT_texture_webp"
KTX = "KHR_texture_basisu"
MESHOPT = "EXT_meshopt_compression"
KEYS = ("albedo", "orm", "normal")
TIERS = ("lod0", "lod1")
BASIS_EXE = CACHE / "codec/node_modules/basisu/bin/win/x64/basisu.exe"


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def digest(b):
    return hashlib.sha256(b).hexdigest()


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def encode_json(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def save_json(path, value):
    path.write_bytes(encode_json(value) + b"\n")


def split(src):
    magic, version, size, n, tag = struct.unpack_from("<4sIII4s", src)
    require((magic, version, size, tag) == (b"glTF", 2, len(src), b"JSON"), "Invalid GLB")
    nb, tag = struct.unpack_from("<I4s", src, 20+n)
    require(tag == b"BIN\0" and nb+n+28 == size, "Invalid GLB buffer")
    doc = json.loads(src[20:20+n])
    require(sorted(i["name"] for i in doc["images"]) == sorted(KEYS), "Unexpected material images")
    return doc, src[28+n:]


def original(pack, entry):
    path = (pack / entry["url"]).resolve()
    require(path.is_relative_to(pack) and path.suffix == ".glb", "Invalid source location")
    data = path.read_bytes()
    require(len(data) == entry["bytes"] and digest(data) == entry["sha256"], "Source changed")
    return split(data)


def physical(view):
    return view.get("extensions", {}).get(MESHOPT, view)


def slice_bytes(body, item):
    start = item.get("byteOffset", 0)
    length = item["byteLength"]
    require(item["buffer"] == 0 and 0 <= start < start + length <= len(body), "Invalid data view")
    return body[start:start+length]


def convert(doc, body, images):
    replace = {}
    for image in doc["images"]:
        require(image["mimeType"] == "image/webp" and "uri" not in image, "Expected embedded WebP")
        image["mimeType"] = "image/ktx2"
        replace[image["bufferView"]] = images[image["name"]]
    for texture in doc["textures"]:
        ext = texture["extensions"]
        require(list(ext) == [WEBP] and "source" not in texture, "Unexpected texture fallback")
        ext[KTX] = ext.pop(WEBP)
    for key in ("extensionsUsed", "extensionsRequired"):
        doc[key][doc[key].index(WEBP)] = KTX

    # Meshopt keeps virtual offsets on buffer 1. Relocate only physical bytes on buffer 0.
    result = bytearray()
    for i, view in enumerate(doc["bufferViews"]):
        item = physical(view)
        payload = replace[i] if i in replace else slice_bytes(body, item)
        item.update(byteOffset=len(result), byteLength=len(payload))
        result.extend(payload)
        result.extend(b"\0" * (-len(result) % 4))
    doc["buffers"][0]["byteLength"] = len(result)
    header = encode_json(doc)
    header += b" " * (-len(header) % 4)
    return (struct.pack("<4sIII4s", b"glTF", 2, 28+len(header)+len(result), len(header), b"JSON")
            + header + struct.pack("<I4s", len(result), b"BIN\0") + result)


def compress(encoder, directory, image, role, q, dimension, compensate=None):
    flags = ["-no_multithreading", "-ktx2", "-no_alpha", "-mipmap", "-mip_clamp", "-comp_level", "1"]
    if role != "albedo":
        flags.append("-linear")
    with Image.open(io.BytesIO(image)) as pixels:
        require(pixels.format == "WEBP" and pixels.size == (dimension, dimension) and
                "A" not in pixels.getbands(), "Unexpected WebP mode or dimension")
        rgb = pixels.convert("RGB")
    identity = image
    if compensate:
        require(role == "albedo", "Only albedo can use local endpoint compensation")
        # ETC1S shares a four-entry palette across each 4x4 block. Bright edges
        # next to deep colours can quantize a non-black texel all the way to zero.
        # Precompensate only proven misses, keeping their RGB differences intact.
        pixels = rgb.load()
        for i, count in compensate.items():
            x, y = i % dimension, i // dimension
            r, g, b = pixels[x, y]
            require(max(r, g, b) > 30, "Unexpected compensation of dark source")
            luma = (54*r + 183*g + 19*b + 128) // 256
            delta = min(54, max(9, 47 - luma) + 10 * (count - 1))
            pixels[x, y] = tuple(min(255, c + delta) for c in (r, g, b))
        identity = rgb.tobytes()
    # A few near-flat maps hit the encoder's own ETC1S CRC guard. Never use a failed
    # output. Try a neighbouring codebook, then independently transcode all mip levels.
    for quality in dict.fromkeys((q, min(q+1, 255), max(1, q-1), min(q+8, 255), 128, 160)):
        token = digest(identity + encoder[1] + encode_json(flags + [quality]))
        compressed = directory / (token+".ktx2")
        if compressed.is_file():
            return compressed.read_bytes(), quality
        with tempfile.TemporaryDirectory(dir=directory) as scratch:
            local = Path(scratch)
            rgb.save(local / "in.png", compress_level=1)
            result = subprocess.run([encoder[0], *flags, "-q", str(quality), "-file", "in.png",
                                     "-output_file", "out.ktx2"], cwd=local,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=300)
            if result.returncode:
                if b"CRC check failed" in result.stdout:
                    continue
                raise RuntimeError("BasisU failed: " + result.stdout[:220].decode(errors="replace"))
            candidate = local / "out.ktx2"
            require(candidate.read_bytes().startswith(b"\xabKTX 20\xbb\r\n\x1a\n"), "KTX2 missing")
            candidate.replace(compressed)
            return compressed.read_bytes(), quality
    raise RuntimeError("BasisU rejected every codebook for " + role)


def texel_probe(src, webp, candidate):
    """Decode the same mip and use the same UV coverage as the final audit."""
    with tempfile.TemporaryDirectory(dir=RUNS) as folder:
        temp = Path(folder)
        (temp / 'source.glb').write_bytes(src)
        with Image.open(io.BytesIO(webp)) as im:
            (temp / 'source.rgb').write_bytes(im.convert("RGB").tobytes())
        (temp / 'probe.ktx2').write_bytes(candidate)
        subprocess.run(["node", "--single-threaded", HERE / "hd_ktx_audit.mjs", "--probe", temp], check=True)
        return read_json(temp / 'probe.json')


def prior_run(name):
    existing = (RUNS / name).resolve()
    require(existing.parent == RUNS and existing.name.startswith("run-") and existing.is_dir(), "Invalid run")
    return existing


def refine(encoder, blobs, src, original_map, dimension, q, baseline):
    """Keep all decisions reproducible from a full run. Never edit the source WebP."""
    correction = {}
    for attempt in range(4):
        data, actual = compress(encoder, blobs, original_map, "albedo", max(230, q), dimension, correction)
        stats = texel_probe(src, original_map, data)
        if not stats["bad"]:
            require(stats["psnrDb"] >= baseline["psnrDb"] and
                    stats["lumaSsim8"] >= baseline["lumaSsim8"] - .001, "Shadow correction reduced quality")
            return data, actual, {"passes": attempt, "texels": len(correction)}
        for i in stats["bad"]:
            correction[i] = correction.get(i, 0) + 1
    raise RuntimeError("Residual near-black texels after bounded refinement")


def select(pack, models, n):
    if n >= len(models):
        return models
    def weight(m):
        return sum(d["bufferViews"][i["bufferView"]]["byteLength"] for lod in TIERS
                   for d in [original(pack, m[lod])[0]] for i in d["images"])
    ranked = sorted(models, key=weight)
    order = [len(models)//2] if n == 1 else [round(i*(len(models)-1)/(n-1)) for i in range(n)]
    return [ranked[i] for i in order]


def build(args, pack, source, run):
    path = Path(args.basisu or os.getenv("BASISU_BIN") or
                (str(BASIS_EXE) if BASIS_EXE.exists() else shutil.which("basisu") or "basisu")).resolve()
    require(path.is_file(), "Install the basisu CLI in .cache/codec or set BASISU_BIN")
    version = subprocess.check_output([path, "-version", "-no_multithreading"], stderr=subprocess.STDOUT)
    require(b"v1.16.3" in version, "Expected Basis Universal 1.16.3")
    encoder = (path, hashlib.sha256(path.read_bytes()).digest())
    blobs = RUNS / "encoded"
    blobs.mkdir(exist_ok=True)
    require(blobs.resolve() == blobs, "Redirected cache")
    destination = run / "candidate"
    (destination / "models").mkdir(parents=True)
    selection = select(pack, source["models"], len(source["models"]) if args.all or args.refine else args.samples)
    manifest = {"version": 1, "models": []}
    quality = dict(zip(KEYS, args.quality))
    fixes = []
    if args.refine:
        prior = prior_run(args.refine)
        settings = read_json(prior / "settings.json")
        audit = read_json(prior / "audit.json")
        require(settings["q"] == quality and settings["digest"] == encoder[1].hex(), "Encoder settings differ")
        require(audit["summary"]["full"] and audit["summary"]["budgetMet"], "A verified full run is required")
        previous = read_json(prior / "candidate/pack-manifest.json")["models"]
        baseline = {(r["model"], r["tier"]):r for r in audit["rows"] if r["role"] == "albedo"}
    actual = []
    started = time.monotonic()
    for index, src in enumerate(selection):
        model = src.copy()
        webp = ktx = 0
        for lod, dim in zip(TIERS, (1024, 512)):
            doc, body = original(pack, src[lod])
            maps = {}
            if args.refine:
                require(src["entityId"] == previous[index]["entityId"], "Changed model order")
                old_doc, old_body = original(prior / "candidate", previous[index][lod])
                old_maps = {im["name"]:slice_bytes(old_body, old_doc["bufferViews"][im["bufferView"]])
                            for im in old_doc["images"]}
            for image in doc["images"]:
                role = image["name"]
                original_map = slice_bytes(body, doc["bufferViews"][image["bufferView"]])
                data, q = compress(encoder, blobs, original_map, role, quality[role], dim)
                if args.refine:
                    require(data == old_maps[role], "Previous run is stale or already refined")
                    prior_stats = baseline[index, lod]
                    if role == "albedo" and prior_stats["droppedToBlack"]:
                        data, q, actions = refine(encoder, blobs, (pack / src[lod]["url"]).read_bytes(),
                                                  original_map, dim, q, prior_stats)
                        fixes.append(dict(model=index, tier=lod, **actions))
                actual.append(q)
                maps[role] = data
                webp += len(original_map)
                ktx += len(data)
            out = convert(doc, body, maps)
            url = src[lod]["url"]
            path = destination / url
            require(path.resolve().parent == destination / "models" and not path.exists(), "Unexpected destination")
            path.write_bytes(out)
            model[lod] = dict(url=url, bytes=len(out), sha256=digest(out))
        manifest["models"].append(model)
        print(f"{index+1}/{len(selection)} texture bytes {webp} -> {ktx}, elapsed {time.monotonic()-started:.1f}s",
              flush=True)
    save_json(destination / "pack-manifest.json", manifest)
    save_json(destination / "required-entities.json",
              dict(version=1, entityIds=[m["entityId"] for m in manifest["models"]]))
    save_json(run / "settings.json", dict(encoder="basisu 1.16.3", digest=encoder[1].hex(), q=quality,
                                           actualQ=actual, full=len(selection) == len(source["models"]),
                                           refined=bool(args.refine), shadowCorrections=fixes))


def verify(root, pack, source, run):
    # Lossy codec quality is measured against the existing WebP, never a private original.
    dest = run / "candidate"
    selected = read_json(dest / "pack-manifest.json")["models"]
    source_by_id = {m["entityId"]:m for m in source["models"]}
    with tempfile.TemporaryDirectory(dir=run) as scratch:
        scratch = Path(scratch)
        for n, candidate in enumerate(selected):
            src = source_by_id[candidate["entityId"]]
            for tier in TIERS:
                doc, body = original(pack, src[tier])
                for img in doc["images"]:
                    data = slice_bytes(body, doc["bufferViews"][img["bufferView"]])
                    with Image.open(io.BytesIO(data)) as im:
                        (scratch / f'{n}-{tier}-{img["name"]}.rgb').write_bytes(im.convert("RGB").tobytes())
        subprocess.run(["node", "--single-threaded", HERE / "hd_ktx_audit.mjs", root, run, scratch], check=True)


def main():
    cli = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    cli.add_argument("--root", type=Path, default=HERE.parent)
    cli.add_argument("--basisu", type=Path, help="Native basisu executable, or set BASISU_BIN")
    cli.add_argument("--quality", type=int, nargs=3, default=[208, 86, 90], metavar=("ALBEDO", "ORM", "NORMAL"),
                     help="ETC1S quality 1..255, default %(default)s")
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument("--samples", type=int, default=3, help="Stratify by texture size, including extremes")
    mode.add_argument("--all", action="store_true", help="Convert all models and enforce combined 15%% byte cap")
    mode.add_argument("--refine", metavar="RUN", help="Improve near-black texels from a verified full run")
    mode.add_argument("--verify", metavar="RUN", help="Existing run directory name")
    args = cli.parse_args()
    require(args.samples > 0 and all(1 <= q <= 255 for q in args.quality), "Quality or sample count out of range")
    root = args.root.resolve()
    private = root / "web/private-assets"
    pack = private / "hd-pack"
    source = read_json(pack / "pack-manifest.json")
    require(source["version"] == 1 and source["models"], "Missing WebP models")
    require(RUNS.resolve() == RUNS and not RUNS.is_relative_to(private), "Redirected workspace")
    RUNS.mkdir(parents=True, exist_ok=True)
    if args.verify:
        run = prior_run(args.verify)
    else:
        run = Path(tempfile.mkdtemp(prefix="run-", dir=RUNS))
        print("Private candidate run", run.name, flush=True)
        build(args, pack, source, run)
    verify(root, pack, source, run)


if __name__ == "__main__":
    main()
