import sys, glob, os
from PIL import Image
d = sys.argv[1]
for f in sorted(glob.glob(os.path.join(d, 'shot-*.png'))):
    im = Image.open(f).convert('RGB')
    ys = []
    for y in range(540):
        p = im.getpixel((110, y))
        if p[2] > 200 and p[0] < 120 and p[1] > 180:
            ys.append(y)
    print(os.path.basename(f), (min(ys), max(ys)) if ys else None, im.getpixel((500, 300)))
