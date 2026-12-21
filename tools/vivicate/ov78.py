import sys
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import capcard as cc
from PIL import Image
out, name, orig, sale, main, sub, wt = sys.argv[1:8]
main=[l for l in main.split('|') if l]
img = Image.new('RGBA',(1080,1920),(0,0,0,0))
cc.price_card(img, name, orig, sale, wt)
bottom=1500; top = bottom - cc.block_h(main, sub)
cc.W = 1050   # 자막만 15px 왼쪽으로: 오른쪽 아이콘 영역 회피
y = cc.caption_box(img, main, top)
if sub: cc.caption_box(img, [sub], y + cc.C['gap'])
img.save(out)
a=img.split()[3]; print(out, 'caption bbox', a.crop((0,top-5,1080,bottom+5)).getbbox(), 'top',top)
