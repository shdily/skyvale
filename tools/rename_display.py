"""Preview or apply the display-name contract. No npm, network or private assets required."""
import argparse
from html import unescape
import json
import os
from pathlib import Path
import re
import stat
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = 'docs/contracts/names.md'
BRAND = 'web/src/app/brand.ts'
IGNORE = {'.git', '.cache', '.vite', 'node_modules', 'dist', 'coverage', 'private-assets',
          'hd-pack', 'modeling-guide', 'shared', 'model', 'playwright-report', 'test-results'}
TEXT = {'.ts', '.tsx', '.mjs', '.cjs', '.jsx', '.js', '.css', '.html', '.json', '.jsonc',
        '.webmanifest', '.md', '.mdx', '.txt', '.py', '.svg', '.yml', '.yaml', '.csv', '.xml'}
TICK = chr(96)
ROW = re.compile(r'^\| ' + TICK + r'([^|]+)' + TICK + r' \| ((?:&#x[\da-fA-F]+;)+) \| ([^|]+) \|$', re.M)


def linked(path):
    return path.is_symlink() or bool(getattr(path.lstat(), 'st_file_attributes', 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT)


def files(root):
    if (root/'.git').exists():
        # A checkout can contain unpublished working files alongside tracked sources.
        tracked = subprocess.check_output(['git','-C',str(root),'ls-files','-z','--','web','docs','README*.md'])
        for name in tracked.decode('utf-8').split(chr(0)):
            rel = Path(name)
            if not name or set(rel.parts) & IGNORE or name in (CONTRACT, BRAND):
                continue
            p = root / rel
            if p.suffix.lower() in TEXT and p.is_file() and p.resolve() == p and not linked(p):
                yield p
        return
    for path in root.glob('README*.md'):
        if not linked(path):
            yield path
    for name in ['web', 'docs']:
        if linked(root / name):
            raise ValueError(f'Cannot follow {name}/ outside checkout')
        for directory, folders, names in os.walk(root / name):
            d = Path(directory)
            folders[:] = [f for f in folders if f not in IGNORE and not f.startswith('dist-') and not linked(d/f)]
            for name in names:
                p = d / name
                if p.suffix.lower() in TEXT and not linked(p) and p != root/CONTRACT and p != root/BRAND:
                    yield p


def brand_values(source):
    values = dict(re.findall(r"(en|zh|subtitle):\s*'([^']+)'", source))
    values['title'] = '{en} · {zh}｜{subtitle}'.format_map(values)
    return values


def compile_names(document):
    mapping = {}
    for _, old, new in ROW.findall(document):
        old = unescape(old)
        if old in mapping and mapping[old] != new:
            raise ValueError(f'Conflicting names for {old}')
        mapping[old] = new
    if not mapping:
        raise ValueError(f'No display names found in {CONTRACT}')
    # Match complete new names first where an old name is a substring of a new name.
    targets = set(mapping.values())
    collisions = [name for name, new in mapping.items() if name != new and name in targets]
    if collisions:
        raise ValueError(f'Non-idempotent display names: {collisions}')
    names = sorted(targets | set(mapping), key=lambda s: (-len(s), s))
    matcher = re.compile('|'.join(map(re.escape, names)))
    lookup = {k: v for k, v in mapping.items() if k != v}
    # Only English multi-word display phrases allow typography/case variants.
    phrases = [(re.compile(r"[ \t]+".join(map(re.escape, k.split())), re.I), v)
               for k, v in lookup.items() if k.isascii() and " " in k]

    def replace(value):
        value = matcher.sub(lambda m: lookup.get(m[0], m[0]), value)
        for pattern, new in phrases:
            value = pattern.sub(lambda _: new, value)
        return value

    return replace


def sync_static(file, source, brand):
    if file in ('README.md', 'README.zh-CN.md'):
        source = re.sub(r'^# [^\n\r]+ · [^\n\r]+｜[^\n\r]+$', lambda _: '# '+brand['title'], source, count=1, flags=re.M)
    elif file == 'web/index.html':
        source = re.sub(r'(<title>).*?(</title>)', lambda m: m[1]+brand['title']+m[2], source)
        source = re.sub(r'(<meta name="apple-mobile-web-app-title" content=")[^"]*',
                        lambda m: m[1]+brand['zh'], source)
        source = re.sub(r'(<strong data-brand="zh"[^>]*>)[^<]*', lambda m: m[1]+brand['zh'], source)
        source = re.sub(r'(<span data-brand="subtitle"[^>]*>)[^<]*', lambda m: m[1]+brand['subtitle'], source)
    elif file == 'web/public/manifest.json':
        source = re.sub(r'("(name|short_name)"\s*:\s*)"[^"]*"', lambda m: m[1]+json.dumps(
            brand['zh' if m[2] == 'short_name' else 'title'], ensure_ascii=False), source)
    return source


def check_ids(before, after, file):
    # Protect literal ids, object keys, slug references and numeric parameters.
    if isinstance(before, dict):
        if before.keys() != after.keys():
            raise ValueError(f'{file}: object keys changed')
        for key, value in before.items():
            if key == 'id' or key.endswith('Id'):
                if value != after[key]:
                    raise ValueError(f'{file}: {key} changed')
            check_ids(value, after[key], file)
    elif isinstance(before, list):
        if len(before) != len(after):
            raise ValueError(f'{file}: length changed')
        for a, b in zip(before, after):
            check_ids(a, b, file)
    elif before != after and (not isinstance(before, str) or re.fullmatch(r'[-a-zA-Z0-9_.:/#]+', before)):
        raise ValueError(f'{file}: non-display value changed')


LITERAL_IDS = re.compile(r"""\b(?:id|\w+Id|storageKey|databaseName)\s*:\s*(['"])([^'"\r\n]+)\1""")


def plan(root, document, brand, prepare=None):
    replace = compile_names(document)
    changes = {}
    for path in files(root):
        relative = path.relative_to(root).as_posix()
        data = path.read_bytes()
        if relative.endswith('.mesh.json') and data.isascii():
            continue
        src = data.decode('utf-8')
        value = prepare(relative, src) if prepare else src
        value = sync_static(relative, replace(value), brand)
        if value == src:
            continue
        if replace(value) != value:
            raise ValueError(f'{relative}: second application would change this file')
        if relative.endswith('.json'):
            check_ids(json.loads(data), json.loads(value.lstrip('\ufeff')), relative)
        elif relative.endswith(('.ts', '.tsx', '.mjs', '.js')):
            if LITERAL_IDS.findall(src) != LITERAL_IDS.findall(value):
                raise ValueError(f'{relative}: stable ID or storage key changed')
            if relative.endswith('/citizens.ts') and re.search(r'\bid:\s*district\s*\+', value):
                raise ValueError('Separate citizen IDs from display labels before renaming a district')
        changes[path] = (data, value.encode('utf-8'))
    return changes


def apply(changes, write):
    if write:
        for path, (expected, _) in changes.items():
            if path.exists() != (expected is not None) or path.exists() and (linked(path) or path.read_bytes() != expected):
                raise RuntimeError(f'Concurrent edit detected in {path}')
        for path, (_, data) in changes.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    print(json.dumps({'write':write,'files':len(changes)}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='apply reviewed changes')
    args = parser.parse_args()
    changes = plan(ROOT, (ROOT/CONTRACT).read_text('utf-8-sig'), brand_values((ROOT/BRAND).read_text('utf-8-sig')))
    for file in sorted(changes):
        print(file.relative_to(ROOT))
    apply(changes, args.write)
