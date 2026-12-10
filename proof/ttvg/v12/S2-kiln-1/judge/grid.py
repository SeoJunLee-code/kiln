import sys, glob
from PIL import Image, ImageDraw
d = sys.argv[1]
fs = sorted(glob.glob(d + '/shot-*.png'))
ims = [Image.open(f).resize((480, 270)) for f in fs]
W = Image.new('RGB', (960, 270 * ((len(ims) + 1) // 2)))
dr = ImageDraw.Draw(W)
for i, im in enumerate(ims):
    x, y = (i % 2) * 480, (i // 2) * 270
    W.paste(im, (x, y))
    dr.text((x + 200, y + 255), fs[i].split('shot-')[1][:6], fill=(255, 255, 0))
W.save(d + '/grid.png')
