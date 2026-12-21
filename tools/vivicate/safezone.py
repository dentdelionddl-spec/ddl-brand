"""9:16(1080x1920) 광고 소재 레이아웃 기준과 자동 점검.

※ VIVICATE 소재 제작 기준(2026-12-21 확정)은 같은 폴더의 README.md를 따른다:
  출력 1440×2560·1440×1800, 9:16 자막 아래 끝 78%(1080 기준 1500). 아래 SAFE 하단(1248)은 메타 공식 최대치라 자막 위치 기준으로 쓰지 않는다.

기준 근거 (2026-12-14 확인):
- Meta 광고 가이드, Instagram 릴스 동영상: 위 14%, 아래 35%, 좌우 6%에 텍스트·로고·주요 요소를 두지 말 것
  https://www.facebook.com/business/ads-guide/update/video/instagram-reels
- Meta 비즈니스 지원 센터, 스토리 및 릴스 광고의 텍스트 오버레이 및 표시 영역 정보:
  9:16 스토리·릴스·피드·Facebook 인스트림 릴스 공통, 고지 사항이 있는 릴스 광고는 아래 40%
  https://www.facebook.com/business/help/980593475366490
- 실측(2026-12-14, 승호님 아이폰 캡처): 9:16보다 긴 화면은 확대되어 좌우 약 96px씩 잘림 → 좌우는 메타 6%(65px)보다 엄격하게 100px.

사용법:
  python3 -P safezone.py png  overlay.png [--disclaimer]   # 렌더 전 오버레이 PNG 점검 (정확)
  python3 -P safezone.py video in.mp4 [--disclaimer]      # 완성 영상 점검 (고정된 글자·박스 추정)
  python3 -P safezone.py guide in.mp4 out.jpg              # 금지영역 빨간 표시 + 0.5초 간격 프레임 띠
위반이 있으면 종료 코드 1.
"""
import sys
import subprocess
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

W, H = 1080, 1920

# --- 메타 공식 표시 영역 ---
META_TOP = round(H * 0.14)        # 269
META_BOTTOM = round(H * 0.35)     # 672
META_BOTTOM_DISCLAIMER = round(H * 0.40)  # 768
META_SIDE = round(W * 0.06)       # 65

# --- 우리 기준 (메타보다 같거나 엄격) ---
SAFE_TOP = 270
SAFE_SIDE = 100                   # 실측 좌우 잘림 96px
def safe_bottom(disclaimer=False):
    return H - (META_BOTTOM_DISCLAIMER if disclaimer else META_BOTTOM)   # 1248 / 1152

SAFE = dict(x0=SAFE_SIDE, y0=SAFE_TOP, x1=W - SAFE_SIDE, y1=safe_bottom())

# --- 레이아웃 값 (capcard.py가 이 값을 씀) ---
FONT = "/System/Library/Fonts/AppleSDGothicNeo.ttc"   # index 0 Regular, 2 Medium, 4 SemiBold
CAP = dict(size=57, index=2, line_h=70, pad_x=26, pad_y=16, gap=24, max_lines=3,
           max_box_w=W - 2 * SAFE_SIDE - 40,   # 840
           bottom=1240, min_top=540, box_alpha=235)
CARD = dict(right=120, name_y=290, price_y=372, weight_y=464,
            name_size=50, orig_size=50, sale_size=68, weight_size=46)
LOGO = dict(width=250, top=300)


def violations(boxes, disclaimer=False):
    """boxes: [(x0,y0,x1,y1,label)] → 위반 문장 목록"""
    yb = safe_bottom(disclaimer)
    out = []
    for x0, y0, x1, y1, lab in boxes:
        if y0 < SAFE_TOP:
            out.append(f"{lab}: 위쪽 {y0}px < {SAFE_TOP} (상태바·프로필 영역)")
        if y1 > yb:
            out.append(f"{lab}: 아래 끝 {y1}px > {yb} (하단 UI 영역)")
        if x0 < SAFE_SIDE:
            out.append(f"{lab}: 왼쪽 {x0}px < {SAFE_SIDE} (좌우 잘림)")
        if x1 > W - SAFE_SIDE:
            out.append(f"{lab}: 오른쪽 {x1}px > {W - SAFE_SIDE} (좌우 잘림)")
    return out


def _components(mask, min_area=300, close=25):
    m = ndimage.binary_closing(mask, structure=np.ones((close, close)))
    lab, n = ndimage.label(m)
    boxes = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sl is None:
            continue
        ys, xs = sl
        if (lab[sl] == i).sum() < min_area:
            continue
        boxes.append((xs.start, ys.start, xs.stop, ys.stop))
    return boxes


def check_png(path, disclaimer=False):
    im = Image.open(path).convert("RGBA")
    if im.size != (W, H):
        sys.exit(f"{path}: 1080x1920 전체 캔버스 오버레이만 점검합니다(지금 {im.size}). 로고는 캔버스에 배치한 PNG로 점검하세요.")
    a = np.array(im)[..., 3] > 40
    boxes = [(*b, f"요소{i + 1}") for i, b in enumerate(_components(a))]
    return boxes, violations(boxes, disclaimer)


def _frames(path, n=12):
    dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                         "-of", "csv=p=0", path]).decode().strip())
    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path, "-vf",
                                   f"fps={n}/{dur},scale={W}:{H}", "-frames:v", str(n),
                                   "-f", "rawvideo", "-pix_fmt", "gray", "-"])
    return np.frombuffer(raw, np.uint8).reshape(-1, H, W)


def check_video(path, disclaimer=False):
    """프레임 내내 고정된 아주 밝은 글자(>215) 묶음을 찾아 위치를 추정한다. 근사치라 가이드 그림으로 눈 확인 병행."""
    f = _frames(path).astype(np.int16)
    static = (f.max(0) - f.min(0)) < 10
    bright = f.min(0) > 215
    boxes = [(*b, f"고정글자{i + 1}") for i, b in enumerate(_components(static & bright, min_area=150, close=31))]
    return boxes, violations(boxes, disclaimer)


def guide(path, out, disclaimer=False):
    g = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(g)
    red = (255, 0, 0, 90)
    yb = safe_bottom(disclaimer)
    d.rectangle([0, 0, W, SAFE_TOP], fill=red)
    d.rectangle([0, yb, W, H], fill=red)
    d.rectangle([0, SAFE_TOP, SAFE_SIDE, yb], fill=red)
    d.rectangle([W - SAFE_SIDE, SAFE_TOP, W, yb], fill=red)
    gp = out + ".guide.png"
    g.save(gp)
    subprocess.check_call(["ffmpeg", "-v", "error", "-y", "-i", path, "-i", gp, "-filter_complex",
                           f"[0:v]scale={W}:{H}[b];[b][1]overlay,fps=2,scale=216:384,tile=10x1",
                           "-frames:v", "1", out])


if __name__ == "__main__":
    mode, path = sys.argv[1], sys.argv[2]
    disc = "--disclaimer" in sys.argv
    if mode == "guide":
        guide(path, sys.argv[3], disc)
        sys.exit(0)
    boxes, bad = (check_png if mode == "png" else check_video)(path, disc)
    for b in boxes:
        print("  ", b)
    print("통과" if not bad else "위반:\n  " + "\n  ".join(bad))
    sys.exit(1 if bad else 0)
