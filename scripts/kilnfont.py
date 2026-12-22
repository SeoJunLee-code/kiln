"""Cuts Hahmlet 700 down to the letters the sponsor page's h1, h2 and brand use.

    pip install fonttools brotli; npm pack @fontsource/hahmlet; tar xzf fontsource-hahmlet-*.tgz
    python3 scripts/kilnfont.py package/files

Run it after changing a heading: tests/sponsors.test.ts says when a letter is missing.
"""
import io, pathlib, re, sys
from fontTools import merge, subset
from fontTools.ttLib import TTFont

here = pathlib.Path(__file__).resolve().parent.parent / 'website/ko/support'
html = (here / 'index.html').read_text('utf8')
said = ''.join(re.sub('<[^>]+>', '', t) for t in re.findall(r'<h[12][^>]*>(.*?)</h[12]>|<a class="brand"[^>]*>(.*?)</a>', html, re.S) for t in t)
chars = ''.join(sorted(set(said + ' ')))
files = pathlib.Path(sys.argv[1])
parts, left = [], set(chars)
for name in ('hahmlet-latin-700-normal.woff2', 'hahmlet-korean-700-normal.woff2'):
    font = TTFont(files / name)
    have = left & {chr(c) for c in font.getBestCmap()}
    left -= have
    s = subset.Subsetter(subset.Options(layout_features=[], hinting=False, notdef_outline=True))
    s.populate(text=''.join(have))
    s.subset(font)
    font.flavor = None
    buf = io.BytesIO()
    font.save(buf)
    buf.seek(0)
    parts.append(buf)
if left:
    sys.exit(f'not in the font: {sorted(left)}')
out = merge.Merger().merge(parts)
out.flavor = 'woff2'
out.save(here / 'hahmlet-kiln.woff2')
(here / 'hahmlet-kiln.txt').write_text(chars.strip() + '\n', 'utf8')
print(len(chars), 'letters', (here / 'hahmlet-kiln.woff2').stat().st_size, 'bytes')
