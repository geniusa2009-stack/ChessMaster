"""Emit a public download catalog. Older packs stay on Releases, outside Pages."""
import json
import re
import parts

def catalog(tags):
    rows = []
    for tag in tags:
        match = re.fullmatch(r'corpus-games-(\d{4}-\d{2})-[a-z0-9]+(?:-[0-9a-f]{64})?',tag)
        if match:
            base = f'https://github.com/{parts.REPO}/releases/download/{tag}/'
            rows.append(dict(month=match[1], tag=tag, download=base+tag+'.tar', checksums=base+'SHA256SUMS'))
    return rows

if __name__ == '__main__':
    print(json.dumps(catalog(parts.releases())))
