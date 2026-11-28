# DDL 브랜드커머스 관리

브랜드를 고르면 그 브랜드의 **채널별 매출 목표·실적 / 운영 캘린더 / 업무 / 제품**이 한 화면에 뜹니다.
정적 페이지 + Vercel 함수 + Supabase입니다. 브라우저는 Supabase를 직접 열지 않고, 입력은 그 요청으로 바로 저장됩니다.

```
브라우저(ddl-brand.vercel.app)  ──POST──►  /api/notion (Vercel 함수)  ──►  Supabase
                                         (관리자 비밀번호 확인, 서비스 롤)
```

공개 일정은 `/api/schedule` 이 같은 테이블을 읽습니다.
콘텐츠 **분석** 탭은 `/api/threads-performance` 가 `threads_performance` 를 읽습니다.
**광고** 탭은 `/api/meta-ads` 가 `public.meta_ads_daily_read` (원본 `ads.meta_ads_daily`, n8n이 매일 넣음)를 읽습니다. 오브서울·비비케이트만 연결돼 있고, 임베드 화면에서는 막혀 있습니다. 뷰 SQL은 `supabase/migrations/20261129100000_meta_ads_read.sql` (운영 DB에 적용됨). 같은 관리자·공유 키를 쓰고, 서비스 롤 키는 서버에만 있습니다. 수집기 적용 순서는 `supabase/README.md` 에 있습니다.

---

## 1. 배포 전에 할 일

1. Supabase SQL Editor에서 `supabase/migrations/20261128143000_ddl_brand_supabase_cutover.sql` 을 한 번 실행합니다. 이미 옮겨 둔 `notion` 스키마 행은 지우지 않습니다.
2. 아래 환경변수를 넣습니다.
3. 그 다음 이 코드를 배포합니다.

`index.html`과 `api/`를 Vercel 프로젝트 하나로 함께 배포합니다. 주소는 `https://ddl-brand.vercel.app`입니다.

SQL을 적용하기 전에는 조회가 실패합니다. 실시간 구독용 SQL(역할·RLS·publication)까지 들어 있습니다. `SUPABASE_JWT_SECRET` 이 없으면 화면은 8초마다 변경분 조회로 따라갑니다.

## 2. Vercel 환경변수

Vercel → 프로젝트 → Settings → Environment Variables

| 이름 | 필수 | 값 |
|---|---|---|
| `SUPABASE_URL` | 필수 | Supabase 프로젝트 URL |
| `SUPABASE_SERVICE_ROLE_KEY` | 필수 | 서비스 롤 키. 서버 전용. 브라우저·`index.html`에 넣지 않습니다 |
| `ADMIN_KEY` | 필수 | 관리자 비밀번호. 길고 무작위로 (예: `openssl rand -base64 24`) |
| `SUPABASE_JWT_SECRET` | 실시간 | 대시보드 JWT secret. 5분짜리 읽기 전용 토큰을 서명합니다. 없으면 8초 폴링 |
| `SUPABASE_ANON_KEY` | 실시간 | 브라우저 Realtime 연결에 쓰는 공개 키. 테이블 권한은 없습니다 |
| `ALLOW_ORIGIN` | 선택 | CORS 허용 주소, 쉼표로 여러 개. 기본값 `https://ddl-brand.vercel.app` |

`NOTION_TOKEN` 과 `EXTRA_DB_IDS` 는 더 이상 읽지 않습니다. 값을 바꾼 뒤에는 **Redeploy**해야 반영됩니다.

### 관리자 비밀번호 넣기

운영 사이트에서 처음 노션과 연결할 때 비밀번호를 묻는 창이 뜹니다. `ADMIN_KEY`와 같은 값을 넣으면 그 브라우저에 저장되고, 이후엔 묻지 않습니다.
**설정 → 노션 동기화 → 관리자 비밀번호**에서 바꾸거나 지울 수도 있습니다.
비밀번호는 브라우저(localStorage)에만 남고 내보내기 파일·노션에는 들어가지 않습니다. 기기·브라우저마다 한 번씩 넣어야 합니다.

정적 페이지라 코드에 비밀값을 숨길 수 없어서, 비밀값은 사람이 입력하고 서버가 `ADMIN_KEY`와 비교하는 방식을 씁니다.
비밀번호가 새면 `ADMIN_KEY`를 바꾸고 Redeploy하면 됩니다(모든 기기에서 다시 입력).

서비스 롤 키는 서버에만 있습니다. 다른 탭의 변경은 Supabase Realtime(`brand_realtime` 역할, SELECT RLS)로 받고, 그 토큰을 못 만들면 8초마다 `/api/notion` 의 `changes` 를 읽습니다.

### 프록시가 받는 요청

| 누구 | 보내는 헤더 | 할 수 있는 일 |
|---|---|---|
| 운영 사이트 (관리자) | `X-Admin-Key` | 허용 DB 안에서 조회·생성·수정·삭제·업로드 |
| 공유 링크 `?s=키` | `X-Share-Key` | 그 브랜드 행만 조회 (콘텐츠·업무·매출·제품·기획·비용·액션·레퍼런스·성과). 공장 공유만 유입·문의 집계 |
| 임베드 `?embed=1&brand=…` | `X-Embed-Brand` | 그 브랜드의 콘텐츠·업무·기획만 조회 |
| 그 밖 | 없음 | `401` |

- 허용 DB는 `lib/pages.js` 의 표입니다(`index.html`의 `NOTION_DB`와 같은 ID). 목록 밖 DB는 관리자라도 `403`입니다.
- 공유·임베드에서는 쓰기가 막혀 있습니다. 쓰기가 필요한 임베드(업로드 화면)는 처음 저장할 때 관리자 비밀번호를 묻습니다.
- 공유 링크는 공유키가 비밀이라 안전하지만, 임베드 주소에는 비밀이 없어 브랜드 이름만 알면 그 브랜드 일정이 보입니다. 외부에 일정만 보일 땐 `/api/schedule?brand=…`를 쓰세요.

## 3. 저장 테이블

행은 Supabase `notion` 스키마에 이미 있습니다. API는 `public` 의 security_invoker 뷰로 읽고 씁니다. 화면의 DB ID는 예전과 같습니다.

`프로젝트 DDL > 🛍 브랜드커머스 관리` 의 ID는 `index.html`에 미리 넣어 뒀습니다.
브랜드 선택지(VIVICATE·ARIKIV·AUBE SEOUL·RUHEL·USUEL·FLUD K·OOTN)와 유형·영역·담당자 옵션도 채워져 있습니다.

| DB | ID | 뷰 |
|---|---|---|
| 콘텐츠 캘린더 | `22c3381ad8e44f239be74fdd3243eba3` | 월 캘린더 |
| 업무 | `047f49d200d74848b78adbb90f93906a` | 영역별 보드 (To do만) |
| 매출 | `5ca27a6560214303bc77b2da9e48ce02` | 표 |
| 제품 | `ddd18f71b6c9475abc59f74881cff410` | 파이프라인 보드 |

매출 DB에는 VIVICATE 8·9월 온라인 목표(자사몰 800·1,000 / ZVZO 200·200 / 29CM 900·1,200만원)를 넣어 뒀습니다.

`로컬ID` 열은 화면의 행과 서버 행을 짝지어 주는 값이라 비우지 마세요.

---

## 쓰는 법

- **요약** — 채널 막대에 세로선이 하나 그어져 있습니다. 오늘까지 지나간 달의 비율(진도선)이라, 막대가 이 선보다 짧으면 페이스가 밀린 겁니다. 밀린 채널은 색이 흐려집니다.
- **콘텐츠 캘린더** — 날짜 칸의 `+`로 항목을 넣습니다. 8개 유형 중 이달 한 건도 없는 유형은 요약 화면에 빨간 점선으로 표시됩니다.
- **업무** — 영역별로 `7일 이내 / 이후` 두 열, 마감 임박순 정렬, D-DAY 표기. 지난 건 D+로 바뀝니다.
- **매출** — 목표·실적을 칸에 바로 입력하면 저장됩니다. 채널 구성은 브랜드별로 다르게 둘 수 있습니다.
- **모든 브랜드 비교** — 7개 브랜드를 같은 진도선 기준으로 한 화면에서 봅니다.

입력은 바로 서버에 저장됩니다. 다른 탭·다른 기기는 같은 주소에서 그 변경을 봅니다.

## 손볼 자리

- 브랜드·채널 구성: 설정 화면에서 바로 수정 (코드 수정 불필요)
- 콘텐츠 유형, 업무 영역, 담당자, 제품 상태: `index.html` 위쪽 `TYPES` / `AREAS` / `OWNERS` / `PSTATUS` 상수
- 색: `:root` 변수와 브랜드별 `hue` 값(0–360)
