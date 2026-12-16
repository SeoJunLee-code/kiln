import sys, glob, os
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
fs = sorted(glob.glob(os.path.join(d, 'shot-*.png')))
ims = [Image.open(f).convert('RGB').resize((480, 270)) for f in fs]
cols = 3
W = Image.new('RGB', (480 * cols, 270 * ((len(ims) + cols - 1) // cols)), 'white')
for i, im in enumerate(ims):
    ImageDraw.Draw(im).text((380, 250), os.path.basename(fs[i])[5:11], fill=(255, 0, 0))
    W.paste(im, ((i % cols) * 480, (i // cols) * 270))
W.save(out)
