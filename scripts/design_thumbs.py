"""Design pictures (menu thumbnails and page images): white background, model trimmed with an even margin.
Run after build-media.mjs:  python scripts/design_thumbs.py"""
import json
import os
from collections import deque

from PIL import Image

content = json.load(open('old_site_data/content.json', encoding='utf-8'))
media = json.load(open('src/ui/media.v2.json', encoding='utf-8'))
slugs = ['linear-actuator-steering-mechanism', 'electronics-mounting-rack']
slugs += [d['slug'] for d in content['models_and_designs']['items']]
os.makedirs('public/design-thumbs', exist_ok=True)


def near(a, b, limit):
    return all(abs(x - y) <= limit for x, y in zip(a, b))


pictures = []
for slug in slugs:
    pictures.append((media[slug]['thumb'], slug))
    pictures += [(url, f'{slug}-{i}') for i, url in enumerate(media[slug]['images'])]

for url, name in pictures:
    im = Image.open('public' + url).convert('RGB')
    w, h = im.size
    px = im.load()
    # Flood the background from the border: small steps follow soft gradients,
    # the cap against the starting colour stops it creeping into the model.
    queue = deque((x, y, px[x, y]) for x in range(w) for y in (0, h - 1))
    queue.extend((x, y, px[x, y]) for y in range(h) for x in (0, w - 1))
    seen = {(x, y) for x, y, _ in queue}
    background = []
    while queue:
        x, y, seed = queue.popleft()
        background.append((x, y))
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen:
                if near(px[nx, ny], px[x, y], 3) and near(px[nx, ny], seed, 28):
                    seen.add((nx, ny))
                    queue.append((nx, ny, seed))
    for point in background:
        px[point] = (255, 255, 255)
    # Ignore faint JPEG speckle when finding the model's bounds.
    box = im.convert('L').point(lambda v: 255 if v < 244 else 0).getbbox()
    im = im.crop(box)
    pad = round(max(im.size) * 0.05)
    out = Image.new('RGB', (im.width + 2 * pad, im.height + 2 * pad), 'white')
    out.paste(im, (pad, pad))
    out.save(f'public/design-thumbs/{name}.jpg', quality=92)
    print(name, out.size)
