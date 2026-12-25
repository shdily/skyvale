"""Package the harbor packet maps with offline mipmaps using Khronos ktx 4.4."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets" / "generated"
HEIGHT = "harbor-wave-packets-height-4k"
RELIEF = "harbor-wave-packets-normal-roughness-4k"


def run(*command):
    subprocess.run(command, check=True)


def height_mips(image_path, temporary, signed_range=None):
    """Average the 16-bit scalar before packing, including across byte carries."""
    with Image.open(image_path) as image:
        channels = np.asarray(image.convert("RGB"), dtype=np.uint16)
    samples = channels[:, :, 0] * 256 + channels[:, :, 1]
    paths = []
    error = None
    while True:
        stem = temporary / f"height-mip-{len(paths):02}"
        if signed_range is None:
            # The KTX creator discards blue when writing VK_FORMAT_R8G8_UNORM.
            packed = np.zeros((*samples.shape, 3), dtype=np.uint8)
            packed[:, :, 0] = samples >> 8
            packed[:, :, 1] = samples & 255
            path = stem.with_suffix(".png")
            Image.fromarray(packed).save(path, compress_level=0)
        else:
            source = (samples.astype(np.float32) * (2 * signed_range / 65535) - signed_range)
            encoded = source.astype("<f2")
            path = stem.with_suffix(".raw")
            encoded.tofile(path)
            if not paths:
                decoded = encoded.astype(np.float32)
                delta_micrometers = (decoded - source) * 1e6
                error = {
                    "minSourceMeters": float(source.min()),
                    "maxSourceMeters": float(source.max()),
                    "minDecodedMeters": float(decoded.min()),
                    "maxDecodedMeters": float(decoded.max()),
                    "maxAbsMicrometers": float(np.abs(delta_micrometers).max()),
                    "rmsMicrometers": float(np.sqrt(np.mean(delta_micrometers ** 2))),
                }
        paths.append(path)
        if samples.shape == (1, 1):
            return paths, error
        samples = samples.reshape(samples.shape[0] // 2, 2, samples.shape[1] // 2, 2)
        samples = ((samples.sum(axis=(1, 3), dtype=np.uint32) + 2) // 4).astype(np.uint16)


def describe(path):
    with path.open("rb") as stream:
        return {"file": path.name, "bytes": path.stat().st_size,
                "sha256": hashlib.file_digest(stream, "sha256").hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ktx", default="ktx", help="Path to the Khronos ktx executable")
    parser.add_argument("--output", type=Path, default=SOURCE / "wave-ktx2")
    parser.add_argument("--measure-half-float", action="store_true",
                        help="Also package and measure a signed R16F height candidate")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    height_source = SOURCE / f"{HEIGHT}.png"
    relief_source = SOURCE / f"{RELIEF}.png"
    with TemporaryDirectory(dir=args.output) as directory:
        staging = Path(directory)
        height = staging / f"{HEIGHT}.ktx2"
        relief = staging / f"{RELIEF}.ktx2"
        levels, _ = height_mips(height_source, staging)
        run(args.ktx, "create", "--format", "R8G8_UNORM", "--assign-tf", "linear", "--zstd", "5",
            "--levels", str(len(levels)), *levels, height)
        # Do not renormalize packed RGB. B is micro-roughness rather than a normal component.
        run(args.ktx, "create", "--format", "R8G8B8_UNORM", "--assign-tf", "linear", "--encode", "uastc",
            "--uastc-quality", "2", "--zstd", "5", "--threads", "2", "--generate-mipmap",
            "--mipmap-filter", "box", "--mipmap-wrap", "wrap", relief_source, relief)
        for path in (height, relief):
            run(args.ktx, "validate", path)
        report = {
            "height": {"source": describe(height_source), "ktx2": describe(height),
                       "encoding": "RG8 Zstandard", "levels": len(levels)},
            "normalRoughness": {"source": describe(relief_source), "ktx2": describe(relief),
                                "encoding": "UASTC Zstandard", "levels": len(levels)},
        }
        outputs = [height, relief]
        if args.measure_half_float:
            packet = json.loads((SOURCE / "harbor-wave-packets.json").read_text(encoding="utf-8"))
            half = staging / f"{HEIGHT}-r16f.ktx2"
            half_levels, quantization = height_mips(height_source, staging, packet["heightRangeMeters"])
            size = str(packet["size"])
            run(args.ktx, "create", "--format", "R16_SFLOAT", "--raw", "--width", size, "--height", size,
                "--assign-tf", "linear", "--zstd", "5", "--levels", str(len(half_levels)), *half_levels, half)
            run(args.ktx, "validate", half)
            report["heightHalfFloat"] = {
                "ktx2": describe(half), "encoding": "R16F Zstandard", "levels": len(half_levels),
                "quantization": quantization,
            }
            outputs.append(half)
        for path in outputs:
            path.replace(args.output / path.name)
        (args.output / "manifest.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
