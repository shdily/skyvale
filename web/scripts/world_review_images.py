"""Shared I/O for the script-only native screenshot review steps."""
import json
from contextlib import contextmanager
from pathlib import Path

from PIL import Image

NATIVE = (7680, 4320)
CROP = (512, 320)


def ordered_captures(directory):
    directory = Path(directory)
    report = directory / 'report.json'
    if report.is_file():
        metadata = json.loads(report.read_text(encoding='utf-8-sig'))
        paths = {key: directory / value['file'] for key, value in metadata.items()}
    else:
        paths = {file.stem.removesuffix('-8k'): file for file in sorted(directory.glob('*-8k.png'))}
        metadata = {}
    if len(paths) != 16:
        raise ValueError(f'{directory}: expected 16 native camera captures, found {len(paths)}')
    for path in paths.values():
        if not path.is_file():
            raise FileNotFoundError(path)
    return paths, metadata


@contextmanager
def native_image(file):
    with Image.open(file) as picture:
        if picture.size != NATIVE:
            raise ValueError(f'{file}: expected {NATIVE}, found {picture.size}')
        yield picture


def write_crop(picture, x, y, destination):
    width, height = CROP
    if not (0 <= x < picture.width and 0 <= y < picture.height):
        raise ValueError(f'Crop center outside {picture.size}: ({x}, {y})')
    if picture.width < width or picture.height < height:
        raise ValueError(f'{picture.size} is too small for an unscaled {CROP} crop')
    left = min(max(0, x - width // 2), picture.width - width)
    top = min(max(0, y - height // 2), picture.height - height)
    picture.crop((left, top, left + width, top + height)).convert('RGB').save(destination)
