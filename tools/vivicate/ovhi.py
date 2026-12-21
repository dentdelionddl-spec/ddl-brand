import sys; import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import capcard_hi as cc
from PIL import Image
S=4/3
out, ratio, name, orig, sale, main, sub, wt = sys.argv[1:9]
main=[l for l in main.split('|') if l]
W=1440; H = 2560 if ratio=='916' else 1800
img = Image.new('RGBA',(W,H),(0,0,0,0))
if ratio=='45': cc.K = dict(cc.K, name_y=round(60*S), price_y=round(142*S), weight_y=round(234*S))
bottom = round((1500 if ratio=='916' else 1230)*S)
top = bottom - cc.block_h(main, sub)
cc.price_card(img, name, orig, sale, wt)
if ratio=='916': cc.W = round(1050*S)
y = cc.caption_box(img, main, top)
if sub: cc.caption_box(img, [sub], y + cc.C['gap'])
img.save(out); print(out, top, bottom)
