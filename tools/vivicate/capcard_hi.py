"""골드앤디어 스타일 9:16 오버레이: 검은 박스 자막 + 우측 상단 가격 카드. 1080x1920 RGBA PNG.
레이아웃 값과 안전영역은 safezone.py 기준(메타 공식 14/35/6% + 좌우 실측 100px). 저장 전에 자동 점검하고 위반이면 멈춘다.

usage:
  python3 -P capcard.py out.png "<제품명>" "<정가 또는 ->" "<판매가>" "<줄1>|<줄2>" "<작은 줄 또는 빈칸>" [--weight "중량 1.0g"] [--top 900] [--disclaimer]
  --top 을 안 주면 자막 묶음 아래 끝을 1240px에 맞춘다(하단 35% 바로 위). 제품을 가리면 --top 으로 올린다(540 이상).
"""
import os
import sys
import argparse
import unicodedata
from PIL import Image, ImageDraw, ImageFont, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import safezone as sz
S=1.3333333333333333
sz.W, sz.H = round(sz.W*S), round(sz.H*S)
sz.CAP = {k:(round(v*S) if k not in ("index","max_lines","box_alpha") else v) for k,v in sz.CAP.items()}
sz.CARD = {k:round(v*S) for k,v in sz.CARD.items()}

W, H = sz.W, sz.H
C, K = sz.CAP, sz.CARD
EMO = "/System/Library/Fonts/Apple Color Emoji.ttc"
F_CAP = ImageFont.truetype(sz.FONT, C["size"], index=C["index"])
F_NAME = ImageFont.truetype(sz.FONT, K["name_size"], index=0)
F_ORIG = ImageFont.truetype(sz.FONT, K["orig_size"], index=0)
F_SALE = ImageFont.truetype(sz.FONT, K["sale_size"], index=4)
F_WT = ImageFont.truetype(sz.FONT, K["weight_size"], index=0)
F_EMO = ImageFont.truetype(EMO, 160)
ES = round(56*S)  # 이모지 크기


def is_emoji(ch):
    o = ord(ch)
    return o >= 0x1F000 or 0x2600 <= o <= 0x27BF or o in (0xFE0F, 0x200D) or unicodedata.category(ch) == "So"


def runs(text):
    out, cur, emo = [], "", None
    for ch in text:
        e = is_emoji(ch)
        if emo is None or e == emo:
            cur += ch
        else:
            out.append((cur, emo)); cur = ch
        emo = e
    if cur:
        out.append((cur, emo))
    return out


def emoji_img(s, size):
    ims = []
    for ch in s.replace("️", ""):
        im = Image.new("RGBA", (180, 180), (0, 0, 0, 0))
        ImageDraw.Draw(im).text((0, 0), ch, font=F_EMO, embedded_color=True)
        bb = im.getbbox() or (0, 0, 160, 160)
        ims.append(im.crop(bb).resize((size, size), Image.LANCZOS))
    return ims


def text_w(text, font=F_CAP, esize=ES):
    return sum(len(s.replace("️", "")) * (esize + round(2*S)) if e else font.getlength(s) for s, e in runs(text))


def draw_text(img, x, y, text, font, fill, esize=ES):
    d = ImageDraw.Draw(img)
    asc = font.getmetrics()[0]
    for s, e in runs(text):
        if e:
            for im in emoji_img(s, esize):
                img.alpha_composite(im, (int(x), int(y + asc - esize + round(4*S))))
                x += esize + round(2*S)
        else:
            d.text((x, y), s, font=font, fill=fill)
            x += font.getlength(s)


def box_h(n):
    return C["line_h"] * n + C["pad_y"] * 2 - (C["line_h"] - round(60*S))


def block_h(main, sub):
    return box_h(len(main)) + ((C["gap"] + box_h(1)) if sub else 0)


def caption_box(img, lines, top):
    tw = max(text_w(l) for l in lines)
    bw = tw + C["pad_x"] * 2
    if bw > C["max_box_w"]:
        sys.exit(f"자막이 너무 깁니다({int(bw)}px > {C['max_box_w']}px): {lines} — 문구를 줄이세요")
    x0 = (W - bw) / 2
    bh = box_h(len(lines))
    ImageDraw.Draw(img).rectangle([x0, top, x0 + bw, top + bh], fill=(0, 0, 0, C["box_alpha"]))
    for i, l in enumerate(lines):
        draw_text(img, (W - text_w(l)) / 2, top + C["pad_y"] - round(4*S) + i * C["line_h"], l, F_CAP, (255, 255, 255, 255))
    return top + bh


def shadowed(img, fn):
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    fn(sh, (0, 0, 0, 150))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(4*S)))
    fn(img, None)


def price_card(img, name, orig, sale, weight=""):
    R = W - K["right"]

    def fn(im, col):
        d = ImageDraw.Draw(im)
        white, grey = col or (255, 255, 255, 255), col or (225, 225, 225, 255)
        d.text((R - F_NAME.getlength(name), K["name_y"]), name, font=F_NAME, fill=white)
        sx = R - F_SALE.getlength(sale)
        d.text((sx, K["price_y"]), sale, font=F_SALE, fill=white)
        if orig and orig != "-":
            ow = F_ORIG.getlength(orig)
            ox, oy = sx - round(36*S) - ow, K["price_y"] + round(14*S)
            d.text((ox, oy), orig, font=F_ORIG, fill=grey)
            d.line([ox - 2*S, oy + 31*S, ox + ow + 2*S, oy + 31*S], fill=grey, width=4)
        if weight:
            d.text((R - F_WT.getlength(weight), K["weight_y"]), weight, font=F_WT, fill=white)

    shadowed(img, fn)


def make(out, name, orig, sale, main, sub, weight="", top=None, disclaimer=False):
    main = [l for l in main.split("|") if l]
    if len(main) + (1 if sub else 0) > C["max_lines"]:
        sys.exit(f"자막은 최대 {C['max_lines']}줄입니다")
    bottom = min(C["bottom"], sz.safe_bottom(disclaimer) - 8)
    if top is None:
        top = bottom - block_h(main, sub)
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    price_card(img, name, orig, sale, weight)
    y = caption_box(img, main, top)
    if sub:
        caption_box(img, [sub], y + C["gap"])
    img.save(out)
    boxes, bad = sz.check_png(out, disclaimer)
    if top < C["min_top"]:
        bad.append(f"자막 위쪽 {top}px < {C['min_top']} (가격 카드와 겹칠 수 있음)")
    if bad:
        os.remove(out)
        sys.exit("안전영역 위반, 저장 안 함:\n  " + "\n  ".join(bad))
    print("ok", out, "자막", top, "~", top + block_h(main, sub))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for a in ["out", "name", "orig", "sale", "main", "sub"]:
        p.add_argument(a)
    p.add_argument("--weight", default="")
    p.add_argument("--top", type=int)
    p.add_argument("--disclaimer", action="store_true")
    a = p.parse_args()
    make(a.out, a.name, a.orig, a.sale, a.main, a.sub, a.weight, a.top, a.disclaimer)
