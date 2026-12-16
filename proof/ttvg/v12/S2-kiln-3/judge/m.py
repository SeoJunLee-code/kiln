import sys, glob
from PIL import Image
d, out = sys.argv[1], sys.argv[2]
fs = sorted(glob.glob(d + '/shot-*.png'))
W, H = 480, 270
im = Image.new('RGB', (W * 3, H * ((len(fs) + 2) // 3)))
for i, f in enumerate(fs):
    im.paste(Image.open(f).resize((W, H)), ((i % 3) * W, (i // 3) * H))
im.save(out)
