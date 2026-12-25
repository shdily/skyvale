"""Build one numbered 4x4 contact sheet and optionally export review crops."""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from world_review_images import native_image, ordered_captures, write_crop

TILE = (600, 338)
GUTTER = 16


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('output', type=Path, help='Path to the output PNG')
    parser.add_argument('--crop', action='append', nargs=3, default=[], metavar=('CAMERA', 'X', 'Y'))
    parser.add_argument('--ref-crop', action='append', nargs=3, default=[], metavar=('FILE', 'X', 'Y'))
    args = parser.parse_args()
    if len(args.crop) > 8 or len(args.ref_crop) > 4:
        parser.error('One round allows up to 8 camera crops and 4 reference crops')
    shots, _ = ordered_captures(args.candidate)
    requests = {camera: [] for camera in shots}
    for camera, x, y in args.crop:
        if camera not in shots:
            parser.error(f'Unknown camera: {camera}')
        requests[camera].append((int(x), int(y)))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    crop_dir = args.output.parent / f'{args.output.stem}-crops'
    if args.crop or args.ref_crop:
        crop_dir.mkdir(exist_ok=True)

    width, height = TILE
    sheet = Image.new('RGB', (4 * width + 5 * GUTTER, 4 * height + 5 * GUTTER), '#101620')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(size=19)
    labels = {}
    for index, (camera, path) in enumerate(shots.items()):
        x = GUTTER + index % 4 * (width + GUTTER)
        y = GUTTER + index // 4 * (height + GUTTER)
        with native_image(path) as picture:
            sheet.paste(picture.convert('RGB').resize(TILE, Image.Resampling.LANCZOS), (x, y))
            for crop_x, crop_y in requests[camera]:
                write_crop(picture, crop_x, crop_y, crop_dir / f'{camera}-{crop_x}-{crop_y}.png')
        label = f'{index + 1:02d}  {camera}'
        draw.rectangle((x + 8, y + 8, x + 26 + draw.textlength(label, font=font), y + 39), fill='#101620')
        draw.text((x + 16, y + 12), label, font=font, fill='white')
        labels[f'{index + 1:02d}'] = camera
    for index, (path, x, y) in enumerate(args.ref_crop, 1):
        with Image.open(path) as picture:
            write_crop(picture, int(x), int(y), crop_dir / f'REF-{index:02d}-{Path(path).stem}-{x}-{y}.png')
    sheet.save(args.output)
    args.output.with_suffix('.json').write_text(json.dumps(labels, indent=2), encoding='utf-8')
    print(f'{args.output}: {sheet.width}x{sheet.height}, {len(labels)} views')


if __name__ == '__main__':
    main()
