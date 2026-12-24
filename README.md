# 자산 대시보드

엔화 환테크, 공모주, 부수입(가족 N잡 장부)까지 한 화면에서 보는 개인 통합 자산관리 웹앱입니다.
빌드 도구나 서버 없이 HTML·CSS·JS 파일만으로 동작하고, GitHub Pages로 무료로 배포합니다.

## 화면
- **홈**: 순자산, 자산 비중 도넛, 월별 순자산 추이, 월별 부수입(공모주·엔화·그 밖), 다가오는 공모주 일정
- **자산**: 현금·예금, 주식·ETF, 부동산, 연금·보험, 코인, 기타, 대출·부채를 계좌별로 입력 (엔화는 엔화 화면에서 자동 반영)
- **엔화**: 매수 건별 기록, 목표 매도가·추가 매수 추천가, 환율 차트, 토스 캡처 AI 인식, 월별 실현 수익
- **공모주**: 「청약」(단계별 카드: 청약일 한도·자금·이자 → 배정·손익분기 → 상장일 예상), 「일정」(달력), 「정산」(연도별 최종 수익, 캡처 한 번에 정리). 자금·대출, 증권사 등급, 알림, 계산 기준은 ⚙
- **부수입**: 가족 부수입 장부, 캡처·메모 AI 인식, 분류·사람·연도별 통계, CSV 복사. 엔화 매도와 공모주 매도는 자동으로 장부에 기록
- **설정**: 앱 테마 5가지(미드나잇 골드·오로라 퍼플·포레스트·스카이 블루·벚꽃 핑크), 저장 상태, 지난달 순자산 직접 입력, 백업 복사·불러오기

폰에서는 아래 탭바, 태블릿·PC처럼 넓은 화면에서는 오른쪽 메뉴로 바뀝니다.

## 데이터와 개인정보
- claude.ai 앱(Artifact)으로 열면 Claude 계정 저장소에 저장됩니다.
- GitHub Pages에서 열면 `js/firebase-config.js`에 적힌 무료 Firebase(Firestore)에 구글 로그인으로 저장되어 폰과 태블릿이 자동으로 맞춰집니다. 보안 규칙은 `firestore.rules`를 Firebase 콘솔 → Firestore → 규칙에 붙여 넣습니다.
- 여러 사람이 각자 구글 계정으로 씁니다. `users/<uid>/`는 본인만 읽고 씁니다. 공모주 일정은 `shared/ipo/feed`에 있어 로그인한 모두가 보고, 자동 작업 봇만 씁니다.
- 주식 계좌: 자산 탭에서 종류를 「주식·ETF」로 고르고 종목 이름(예: 삼성전자)·종목코드(국내 6자리)·해외 티커와 수량(평균단가·예수금은 선택)을 넣으면 `shared/prices/want/<코드>`에 코드만 올라가고, 예약 작업이 `python3 tools/prices.py`로 네이버 증권(국내)·Yahoo(해외)·wise.com(환율) 시세를 `shared/prices/items/<코드>`에 씁니다(평일 장중 몇 차례). 앱은 이 시세로 평가금액·손익을 계산합니다.
- 부수입 「함께 쓰기」: `books/<장부 id>` 문서의 `members`에 든 사람끼리 `solEntries`·`solMembers`를 함께 씁니다. 장부 id가 곧 초대 코드이고, 초대 링크는 `…/#join=<id>`입니다. 각자의 설정 `settings/sol.book`에 참여 중인 장부가 적힙니다.
- 둘 다 아니면 그 브라우저(localStorage)에만 저장됩니다.
- 캡처 AI 인식은 Claude 안에서 열었을 때만 보입니다.
저장소가 공개(public)이므로 실제 금액이 담긴 파일(백업 JSON 등)은 절대 커밋하지 마세요.

## 배포 (GitHub Pages, 무료)
1. 저장소 **Settings → Pages**
2. Source: **Deploy from a branch**, Branch: **main** / **(root)** → Save
3. 1~2분 뒤 `https://physicsi2490-lang.github.io/asset-ashboard/` 에서 열립니다.
4. 갤럭시에서는 크롬/삼성 인터넷 메뉴의 **홈 화면에 추가**로 앱처럼 쓸 수 있습니다.

## 로컬에서 보기
```
python3 -m http.server 8000
```
후 `http://localhost:8000` 접속. (ES 모듈을 쓰므로 파일을 더블클릭해서 열면 동작하지 않습니다.)

## 색을 쓸 때
테마마다 색이 바뀌므로 CSS·JS에 색을 직접 적지 말고 `css/app.css` 맨 위의 변수를 씁니다. 예: 포인트 배경 `rgb(var(--acc)/.12)`, 움푹한 칸 `rgb(var(--well)/calc(.25*var(--wk)))`, 얇은 선 `var(--line)`, 그래프 글자 `var(--mut)`. 밝은 테마(스카이 블루·벚꽃 핑크)에서도 확인하세요. 테마 목록은 `js/theme.js`에 있습니다.

## 구조
```
index.html            화면 뼈대
css/app.css           다크·골드 테마, 반응형 레이아웃
js/util.js            금액 포맷, 날짜, CSV 파서
js/db.js              저장소 (claude.ai db / Firebase / localStorage)
js/fb.js              Firebase SDK 묶음 (firebase 13.5.0, app·auth·firestore)
js/firebase-config.js Firebase 웹 앱 설정값
js/ui.js              입력 시트, 토스트, 공통 화면 조각
js/charts.js          외부 라이브러리 없는 SVG 차트 (도넛·추이·막대, 터치 툴팁)
js/yen.js             엔화 환테크
js/ipo.js             공모주
js/sol.js             부수입 장부
js/invest.js          가계부 「투자」(예금·적금·주식) ↔ 자산 탭 연동
js/app.js             홈·자산·설정, 화면 전환, 월별 순자산 기록
```

- 종목 자동완성: 예약 작업이 `python3 tools/stocklist.py`로 국내 주식·ETF 전체 목록을 `shared/stocklist/items/all`에 넣고, 앱이 하루 한 번 받아 둡니다(네트워크 허용: m.stock.naver.com, finance.naver.com).
- 설치형 앱: `manifest.webmanifest`(PNG 아이콘 192·512·maskable)와 `sw.js`(저장하지 않는 서비스 워커)로 크롬·삼성 인터넷에서 「앱 설치」가 돼요.

## 고칠 때 주의
- 휴대폰이 예전 파일을 쓰지 않도록 js 파일을 import할 때 `?v=날짜시각`을 붙여요. 파일을 바꾸면 모든 `?v=` 값을 새 값으로 한꺼번에 바꿔 주세요 (index.html 포함).

## 가계부 「투자」 ↔ 자산
- 가계부 기록 `kind: 'inv'`(cat 예금·적금·주식)는 지출이 아니라 옮긴 돈이라 수입·지출 합계에 넣지 않아요. 가계부를 읽는 도구는 `in`이 아닌 것을 모두 지출로 보면 안 돼요.
- `ap`에 자산을 바꾼 내용을 적어 두고, 고치거나 지우면 그만큼 되돌려요. 기록과 계좌는 `db.putAll`로 한 번에 저장해요. 매달 고정 투자는 `db.freshSave`로 서버의 최신 기록을 확인한 뒤 한 번만 넣어요.
- 주식은 종목·수량을 적으면 보유 수량과 평균단가가, 안 적으면 예수금이 늘어요. 평가금액은 수량 × 종가라서 산 금액을 따로 더하지 않아요.

## 엔화 토스 캡처 (무료, 기기 안에서)
- 「토스 캡처 올리기」: Claude 안이 아니면 가계부와 같은 Tesseract.js로 글자를 읽고 `js/yenocr.js` 규칙으로 환전 내역 목록·상세 화면(적용 환율, 거래 외화 금액, 원화 입금/출금 금액, 일시)·환율 화면을 정리 → 확인 화면에서 종류·수량·환율·날짜·판 매수 건을 고쳐 저장.

- 환전 완료 화면(보낸/받은 금액)도 읽어요. 종류 글자를 못 읽으면 딱 떨어지는 원화(10만원 단위)는 매수, 아니면 매도로 봐요.

## 엔화 실시간 환율 (탭을 열 때만)
- 엔화 탭에 들어올 때·앱을 다시 열 때·🔄을 누를 때만 브라우저가 환율을 받아요 (주기 예약 작업 없음). 순서: 하나은행 매매기준율(quotation-api-cdn.dunamu.com) → open.er-api.com → jsDelivr currency-api (뒤 둘은 하루 1번 갱신).
- 토스 환산 = 받은 환율 + `settings/yen.tossOffset`. 토스 환율을 직접 넣거나 캡처로 읽으면 30분 안의 실시간 값과의 차이로 보정값을 다시 맞춰요.
- 알림: 보유 건 매수가 + `margin`(기본 2) 이상이면 매도, 가장 싼 매수가(보유가 없으면 마지막 매도가) − `buyGap`(기본 2) 이하면 추가 매수. 맨 위 카드에 띄우고, 폰 알림을 허락하면 새 신호일 때만 알림을 보내요. `ruleV` 2로 저장되기 전 옛 설정은 2/2로 읽어요.

## 부수입 AI (Claude, 무료)
- 캡처 정리·AI 정리·부수입 AI에게 묻기는 Claude 안의 페이지 「부수입 AI」(https://claude.ai/artifact/N6jYQuJVc2QjhvskDMGt6n)에서 합니다. 쓰는 사람의 Claude 플랜으로 돌아가서 추가 요금이 없어요.
- 거기서 정리한 기록은 「복사」→ 앱 부수입 탭 「붙여넣기」로 넣습니다. 묻기용 장부는 부수입 탭 「📋 장부 복사」→ 부수입 AI 「장부 붙여넣기」. (1시간 자동 연결 작업은 사용량 때문에 꺼 둠, tools/solsync.py 는 남겨 둠) 저장된 기록 id는 `ai-<원래 id>` 라서 두 번 들어가지 않아요.
- 예약 작업은 `tools/solsync.py mirror` 결과를 부수입 AI의 `sol/mirror` 문서에 써서 묻기에 쓰고, `sol/inbox/items` 중 status가 new인 묶음을 `tools/solsync.py push` 로 옮긴 뒤 status를 sent로 바꿉니다.
- 아래 탭은 설정 → 「아래 탭 고르기」에서 켜고 끄고, 탭을 길게 눌러 끌어 자리를 바꿉니다 (settings/ui 문서에 저장).

## 가계부 (자산 증식)
- `book` 목록: {date, kind in/out, cat, amount, memo}. 일·월·년 보기, 달력, 지출 도넛, 달마다 남은 돈 막대, 누적 자산 선 그래프.
- 부수입(내 기록)은 기본으로 수입에 합쳐 계산 (settings/book.withSol).
- 소비 패턴·소비 조언은 매주 월요일 아침 예약 작업이 `tools/bookweek.py`로 숫자를 뽑아 써서 `settings/bookTips` {date, from, to, patterns[], text}에 저장. 이번 달 화면에 보여 주고, 지난달이거나 리포트가 없거나(다른 가입자) 14일 넘게 밀리면 앱이 규칙으로 계산한 패턴·팁을 보여 줌.
- ✨ AI 정리 (Claude, 무료): 가계부 탭 「✨ AI 정리」 → Claude 아티팩트 「가계부 AI」에서 캡처·메모·말하기로 정리 → 「복사」 → 앱 「붙여넣기」 (`BOOK1:` + base64 JSON, 저장 id `ai-<id>`로 중복 방지). 묻기 전에는 앱 「📋 가계부 복사」(`BOOKLEDGER1:`) → 아티팩트 「가계부 붙여넣기」.
- 👫 함께 쓰는 가계부: `homes/<id>` {owner, members, pending, names}. 초대 링크 `#homejoin=<id>` → 참여 요청(pending) → 기존 참여자가 승인. 각자 `homes/<id>/sums/<uid>`에 달·분류별 합계만 올리고, 맨 아래에서 합쳐 봄 (내역·메모는 공유 안 됨).
- 📌 매달 고정: 기록할 때 「📌 매달 고정」을 켜면 `settings/bookFixed.items` [{id, kind, cat, scope, amount, memo, day(1~28, 31=말일), start, skip[]}]에 저장. 앱을 열 때 그 달 날짜가 지났으면 `book/fx-<id>-<YYYY-MM>`으로 자동 입력(여러 기기에서도 한 번만). 그 달 기록을 지우면 skip에 넣어 다시 안 넣음.
- 기록을 고칠 때도 「📌 매달 고정」을 켜고 끌 수 있어요 (켜면 이 달은 건너뛰고 다음 달부터, 끄면 다음 달부터 멈춤). 「어디에 썼나」 도넛에 분류별 %와 금액 표.
- ⚡ 빠른 입력 (js/quick.js): 📷 캡처 사진은 기기 안에서 글자 읽기(Tesseract.js 5.1.1, `vendor/ocr/`, 한국어 fast + 영어 best_int, Apache-2.0), 📋 카드 문자·🎤 말·글은 규칙으로 금액·날짜·가게·분류를 추측 → 확인 화면에서 「넣기」 한 번. 서버·AI·복사 없이 무료.
  - 설치한 앱(홈 화면)에서는 갤러리 「공유 → 굴려굴려」로 사진을 보내면 바로 읽어요 (manifest share_target → sw.js가 `gul-share` 캐시에 잠깐 보관 → `?shared=1#book`).

## 캡처를 Claude로 읽기 (추가 요금 없음)
- 📷 버튼 → Claude 페이지 「굴려굴려 캡처 읽기」(https://claude.ai/artifact/CX3dBKPJHqdwuxrEbMyb7U, 소스는 `claude-pages/capture.html`)에서 사진·부분을 고르고 「읽기」 → 읽은 값만 앱 주소 `#cap=…`로 돌아와 탭별 확인 화면에 떠요. 저장은 확인한 뒤에만 돼요.
- 받는 쪽은 `js/claudecap.js`, 탭마다 `takeClaude(items)`. 엔화·달러는 실제 환전 거래만 받고 현재 환율·잔액은 받지 않아요.
- 페이지는 주인만 열 수 있어서 다른 가입자는 기본이 「이 폰에서 읽기」(기존 방식)예요. 설정 → 「캡처 읽는 방법」에서 바꿀 수 있어요.
- 읽은 뒤에는 바로 앱으로 넘어가지 않고, 그 페이지에서 글이나 말(「말하기」, 되는 브라우저만)로 고칠 점을 말하면 Claude가 바뀐 값만 고쳐요. ×로 빼기, 되돌리기도 돼요. 「굴려굴려로 보내기」를 눌러야 앱으로 넘어가요.
- `claude-pages/capture.html`을 고치면 Claude 페이지도 같이 새로 올려야 해요.

## 공모주 (js/ipo.js)
- 누구 계좌: `ipos`·`loans`·`brokers` 문서의 `owner`('mom'|'dad', 없으면 나). 같은 종목도 사람마다 한 건씩 따로예요. `IP(w)`가 그 사람의 목록, `IP('all')`은 전체, id로 찾을 때는 `byId`. 홈의 공모주 카드와 일정(`summary`, `upcoming`)은 내 것만 써요. 부수입에는 `soldAll()`로 세 사람 것이 모두 가고, `sol.autoSync`가 이름이 엄마·아빠인 가족(`solMembers`)을 찾아(없으면 만들어) 그 사람 기록으로 넣어요.
- 부모님 청약 이자: 기본은 부모님 돈(자금을 등록하지 않으면 0원), ⚙에서 「내 자금을 빌려서」를 고르면(`settings/ipo.pool`) 내 자금원에서 겹치는 청약까지 함께 계산해요.
- 부수입 겹침 확인: `sol.conflicts()`가 자동 기록(`auto`)과 직접 적은 기록을 종목 이름·날짜·금액으로 견줘 부수입 맨 위와 홈에 알려요. 지우는 것은 사용자가 고른 뒤에만.
- 단계는 `phase(i)`가 정해요: next → sub → done(배정 대기) → wait(상장 대기) → list(오늘 상장) → hold → late(정산 필요) → end. 상태는 저장할 때 숫자에 맞춰 자동(`autoStatus`): 배정 0주면 미배정, 다 팔면 매도완료.
- 최종 수익 = 판 금액 − 공모가로 산 돈 − 매도 수수료·세금 − 청약 수수료 − 환불일까지 대출 이자. 미배정이면 이자만(직접 넣은 수수료가 있으면 그것도) 빠져요.
- 캡처: `takeClaude(items)`가 여러 건을 종목별로 묶어 확인 화면을 띄우고, 나눠 판 것은 `joinSells`로 합쳐요.
- 공모주만: `notIpo`가 일반 주식 매도(청약 기록이 없는 종목, 청약 마감 전 매도, 매입 단가가 공모가와 다른 것, 미배정 종목)를 골라 체크를 빼요. 매수는 다루지 않아요. 배정보다 많이 판 것은 배정 주수만 계산하고, 이미 저장한 매도(`sellLog`)는 다시 더하지 않아요.
- 보유 중: 직접 체크하면 `holding`이 붙고 단계가 held가 돼 따로 모여요. 매도 캡처를 올리거나 다 팔면 저절로 풀려요.
- 환불일은 공식 일정(`shared/ipo/dir/all`, 일정 `refund`)이 먼저고, 없으면 청약 마감일에서 영업일로 계산해요. 증거금률은 스팩 100%(삼성증권 예외), 나머지는 설정값(50%)이에요.
- 이자: 자동 계산(`plan0().autoInt`)이 기본이고, 직접 넣은 `intActual`이 있으면 손익분기·정산·합계 모두 그 값을 써요. 비우면 자동으로 돌아가요.
- 유추: `fillIn`이 빠진 숫자를 채워요. 공모가(내 기록 → 상장 목록 → 환불금액), 판 주수(산 금액 ÷ 공모가 → 배정 주수). 팔았으면 배정 주수를 모두 판 것으로 계산하고, 판 날짜가 없으면 비워 두고 조회 기간(`sellFrom`)으로 연도만 가려요.
- 상장 목록 `shared/ipo/dir/all`(이름|공모가|상장일|주관사:역할|청약 시작|마감|환불일): `tools/ipodir.py`가 만들고, 평일 아침 `ipopush.py check` 때 새 종목을 더해요. 목록에 있고 산 금액이 공모가와 맞으면 등록 안 한 종목도 공모주로 받아요.
- 공용 일정 `shared/ipo/feed` 추가 항목: `underwriters[].base`(일반 최대 주수) / `limits [{grade, max}]`, `minShares`, `outlook {at, mood 좋음|보통|주의, lo, hi, text, points[]}`(상장일 클로드 예상).
- 상장일 아침 알림: 앱이 `settings/push`(알림 열쇠·폰 주소)와 `settings/ipoNext`(손익분기 요약)를 올리고, 평일 아침 예약 작업이 `tools/ipopush.py check` → 필요하면 일정·예상 갱신 → `send --at 08:00`.
