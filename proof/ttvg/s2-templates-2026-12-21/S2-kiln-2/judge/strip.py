import sys, glob
from PIL import Image, ImageDraw
d = sys.argv[1]
files = sorted(glob.glob(d + '/shot-*.png'))
rows = []
for f in files:
    im = Image.open(f).crop((0, 200, 960, 300))
    dr = ImageDraw.Draw(im)
    dr.text((2, 2), f.split('-')[-1][:6], fill=(255, 255, 255))
    rows.append(im)
out = Image.new('RGB', (960, 100 * len(rows)))
for i, r in enumerate(rows):
    out.paste(r, (0, 100 * i))
out.save(d + '/strips.png')
print(len(rows))
