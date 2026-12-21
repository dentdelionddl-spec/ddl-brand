# capcard.py를 배율 S로 키운 사본(capcard_hi.py) 생성
import re, os
HERE=os.path.dirname(os.path.abspath(__file__))
S = 4/3
src = open(os.path.join(HERE,'capcard.py')).read()
src = src.replace('import safezone as sz', 'import safezone as sz\nS=%r\nsz.W, sz.H = round(sz.W*S), round(sz.H*S)\nsz.CAP = {k:(round(v*S) if k not in ("index","max_lines","box_alpha") else v) for k,v in sz.CAP.items()}\nsz.CARD = {k:round(v*S) for k,v in sz.CARD.items()}' % S)
rep = {
 'ES = 56': 'ES = round(56*S)',
 'esize - esize + 4' : 'x',
 'y + asc - esize + 4': 'y + asc - esize + round(4*S)',
 '(esize + 2)': '(esize + round(2*S))',
 'x += esize + 2': 'x += esize + round(2*S)',
 '(C["line_h"] - 60)': '(C["line_h"] - round(60*S))',
 'C["pad_y"] - 4 +': 'C["pad_y"] - round(4*S) +',
 'GaussianBlur(4)': 'GaussianBlur(4*S)',
 'sx - 36 - ow': 'sx - round(36*S) - ow',
 'K["price_y"] + 14': 'K["price_y"] + round(14*S)',
 '[ox - 2, oy + 31, ox + ow + 2, oy + 31], fill=grey, width=3': '[ox - 2*S, oy + 31*S, ox + ow + 2*S, oy + 31*S], fill=grey, width=4',
}
for a,b in rep.items():
    if a in src: src = src.replace(a,b)
    elif a!='esize - esize + 4': print('없음:',a)
open(os.path.join(HERE,'capcard_hi.py'),'w').write(src)
