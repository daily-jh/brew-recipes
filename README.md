# 지훈의 브루 레시피

`src/ledger.py`가 유일한 원장이다. 값을 바꾸면 `python3 build.py`로 `dist/`(홈페이지, 개별 JSON, PC ZIP, 거치 예약 화면)와 `notebook/`(Colab)을 함께 다시 만든다. `dist/`와 `notebook/`은 직접 고치지 않는다.

- 노트북을 다시 만들었다면 Google Drive에 새 파일로 올리고 `COLAB_URL`의 ID를 바꾼 뒤 다시 빌드한다(현재 `xBloom_레시피_등록_v2.ipynb`). 지문이 다르면 홈페이지가 결과를 받지 않는다.
- `theName`은 계정의 기존 항목을 찾는 열쇠이므로 바꾸지 않는다.
- 검사: `node --test tests/*.test.js` 및 `python3 -m unittest tests/test_build.py` (비공식 CLI 전체 검사 시 `XBLOOM_CLI=<비공식 CLI 폴더> python3 -m unittest discover tests`)

## 주요 화면과 디자인 스킨

- **4종 디자인 스킨**: 상단 바 또는 거치 화면에서 `스튜디오`(기본, 애플·구글·네이버 스타일 라이트), `커피`(크레마·에스프레소·로스팅 갈색), `포레스트`(시그니처 크림·딥그린), `OLED`(야간 거치용 딥블랙) 스킨을 전환할 수 있으며 `localStorage`(`brew-skin-v2`)에 저장된다. 레시피마다 커피에서 가져온 색 하나(`ledger.py`의 `tone`)가 점과 머리띠에 쓰인다. 색·움직임 규칙과 토큰 표는 [DESIGN.md](DESIGN.md), 디자인을 새로 할 때의 안내는 [AGENTS.md](AGENTS.md). CSS는 `src/style.css`에 있다.
- **주요 경로**:
  - `#` — 오늘 챙길 것(추천, 맛 평가, 원두 주문), 검색, 상태 요약, 고른 레시피와 물줄기 비교, 레시피 목록, 최근 기록
  - `#live` — 실시간 추출. 머신 저울 값으로 컵이 차고 계획과 실제 물줄기를 겹쳐 그린다. 끝나면 맛을 묻고 다음 분쇄도를 고른다. 머신 없이 12배속 연습 재생도 된다
  - `#flavor` — 원두별 향미 노트. 상품 화면에서 읽은 컵 노트, 바디, 산미를 `src/flavor.js`가 맛 갈래로 풀어 식는 차례대로 알려 주고, 잔마다 느낀 맛(`brew.felt`)을 남긴다. 원두 설명(`about.desc`), 내 등급(`grade`: SSS, S, A, B), 맞는 레시피도 여기서 본다
  - 쓰는 원두, 노트, 분쇄도는 첫 화면, 레시피, 예약 화면의 같은 칸(`beanBar`)에서 보고 바꾼다
  - `#grind` — 분쇄 가이드. 단계(1~80)와 µm, 다른 그라인더 눈금을 `src/grind.js`로 서로 바꾸고, 고른 분쇄도를 지금 쓰는 원두(없으면 레시피의 기본 버전)에 버전으로 저장한다. 환산은 어림값이다
  - `#journal` — 추출 기록, 분쇄도 맛 지도, 전체 백업과 다른 기기에서 읽기
  - `#<slug>` — 레시피 상세(용량 스케일러 `×0.75 / ×1.0 / ×1.25`, BLE 바로 추출, 예약 이동, AI 맛 조정, 2종 비교, 추출 확인)
  - `#ai` — AI 스튜디오(원두→Claude/ChatGPT/Gemini 프롬프트 원클릭 연동, xBloom 공유 링크·AI JSON 즉시 가져오기, 맛 피드백 즉시 미세조정)
  - `#schedule` — 아이폰 단독 예약 추출 허브(자연어 예약 파서, Bluefy 야간 거치 자동 예약, iOS 단축어 `bluefy://` 1탭 자동화, 기존 PC bleUI 2.5.0 연동)
  - `#kiosk` — 거치식 대시보드 v2(`xBloom-bleUI 2.5.0` 구조 차용: 빠른 추출 3슬롯, 온수 `40–95°C`, 실시간 저울·영점, 1탭 비상 정지, 야간 OLED 시계 대기 화면)
  - `#duel` — 이름을 가린 맛 대결. 컵 1·2에 무작위로 숨기고 투표가 끝나면 공개, 전적을 쌓는다
  - `#monthly` — 한 달 결산(달력, 쓴 돈, 가장 좋았던 레시피와 원두)
  - `#community` — xBloom 커뮤니티 레시피. 원두와 산지, 가공, 배전도가 가까운 3종과 직접 찾기
  - `#beans` — 원두 재고와 주문할 날, 내 봉투, 마셔 본 원두 다시 사기, 새 원두 찾기, 판매처
  - `#account` / `#connect` — 로그인 없이 공유 링크(`share-h5.xbloom.com`) 레시피 가져오기, xBloom 계정 로그인 시 내 계정의 다른 레시피 일괄/개별 대시보드 가져오기, Colab/JSON 결과 연결

## 아이폰 단독 자동화 (PC · 서버 없이)

`src/ble.js`가 xBloom Studio BLE 프로토콜(`0000e0ff-3c17-d293-8e48-14fe2e4da212`, `FFE1`/`FFE2`, CRC-16/KERMIT)을 브라우저에서 직접 구현한다. 바이트 규격은 `tests/ble-golden.json`과 한 글자도 다르지 않아야 한다. 이 파일은 [xBloom-bleUI](https://github.com/ennemate/xBloom-bleUI)의 프로토콜 코드로 만든 기준값이며, 테스트가 실패하면 기준값이 아니라 `ble.js`를 고친다. `0x42`를 보내는 순간 추출이 시작된다.

1. **Bluefy 야간 거치 완전 자동**: 아이폰 무료 앱 **Bluefy – Web BLE Browser**에서 홈페이지를 열고 `#schedule`에서 xBloom Studio를 연결한 뒤 시각·레시피·준비 확인 하나를 눌러 예약을 시작한다. `Bluefy`의 화면 꺼짐 방지 기능과 야간 OLED 시계 화면으로 대기하다가 **T-30초** 연결·물/원두 상태 점검 후 정각에 추출 명령을 보낸다(전송과 준비 확인에 5~15초가 걸린다). 준비 확인 한 번에 추출은 한 번이다. 반복 예약은 매번 `준비를 마쳤어요`를 눌러야 하고, 확인이 없거나 5분 넘게 늦으면 건너뛴다. 화면을 새로고침하면 예약이 풀리며 다시 열 때 알려 준다. 아이폰 자동 잠금은 ‘안 함’으로 둔다.
2. **iOS 단축어 1탭 자동화**: 취침 중 화면을 꺼 두고 싶다면 `#schedule`의 **꺼 두고 한 번 누르기**에서 `bluefy://open?url=...` 주소를 복사해 아이폰 `단축어 → 자동화 → 특정 시간 → URL 열기`에 등록한다.
3. **기존 PC bleUI 2.5.0 예약 (선택)**: 머신 옆에 PC가 켜져 있다면 `#schedule`의 **PC로 예약하기**에서 `brew-clock.html`을 내려받아 `bleUI`의 `static/`에 넣고 LAN 주소(`192.168.x.x:8000`)로 연동할 수 있다.

## 기록과 원두 계산

`src/journal.js`(계산), `src/live.js`(저울 추적과 서버 그림), `src/screens.js`(화면)로 나뉜다. 앞의 둘은 `tests/journal.test.js`로 검사한다.

- **추출 끝**: 완료 신호는 컵을 들어야 올 수 있어, 물이 85% 넘게 나오고 컵 무게가 6초 동안 늘지 않으면 끝난 것으로 본다.
- **다음 잔**(`nextStep`): 같은 원두와 레시피의 평가로 한 번에 하나만 바꾼다. 시면 가늘게, 쓰면 굵게(3 또는 5단계)하고, 신 값과 쓴 값을 모두 알면 그 사이를 반으로 좁힌다. 맛은 좋은데 연하거나 진하면 물의 비율을 바꾼다(0.5 단위, 원두량을 곱해 정수가 되는 값). 처음 분쇄도에서 6단계, 비율에서 2 넘게 멀어지면 멈추고 다른 레시피를 권한다. 기록 화면과 AI 스튜디오의 맛 조정이 같은 계산을 쓴다. 단맛 강화만 온도를 바꾸는 새 레시피다.
- **버전**: 사용자가 누를 때만 봉투에 저장되고(`grinds`, `ratios`), 바꾼 값은 레시피마다 버전 2부터 쌓인다(20개). 딱 좋았던 버전은 기본으로 정해 따로 맞추지 않은 원두에도 쓴다. 원장의 레시피는 바뀌지 않으며 늘 버전 1로 되돌릴 수 있다.
- **물줄기 진단**: 마지막 물이 빠진 시간, 붓기를 끝낸 시각, 원두가 머금은 물을 재서 같은 레시피의 지난 잔(2잔 이상)의 가운데 값과 견준다. 기준이 모자라면 잰 값만 보여 준다. 물 빠짐은 8초이면서 30% 넘게 달라야 말한다.
- **봉투 사진**: 이 페이지는 AI를 부르지 않는다. 요청을 복사해 주고, AI의 JSON이나 사진에서 복사한 글자를 `parseBag`이 읽어 칸을 채운다. 저장은 사용자가 한다.
- **원두에 맞는 레시피**: 등록하거나 상품 주소를 바꾸면 한 번 고르게 한다. 먼저 배전도와 가공으로 정한 물 온도와 비율(`fit`, 일반적인 경향으로 정한 어림값)에 가까운 레시피를 보여 준다. 다른 사이트의 상품 페이지는 브라우저가 직접 읽을 수 없어서, 주소와 가진 레시피의 값을 담은 질문(`buildReadPrompt`)을 AI 앱에 넘기고 AI의 답을 붙여 넣게 한다. 네이버 상품은 AI가 열면 로그인 화면으로 넘어가서(`needsPhoto`), 사람이 연 화면을 캡처해 함께 보내게 한다. 캡처는 원두마다 6장까지 `src/shots.js`가 이 브라우저의 IndexedDB(`brew-shots`)에 줄여서 저장하고, 공유창으로 질문과 함께 보낸다. 전체 백업 파일에 함께 들어간다. `parseBeanAnswer`는 가진 레시피의 이름이 맞는지, 새 레시피를 머신이 받는지 확인한다.
- **AI 앱 열기**: 아이폰은 진짜 링크를 직접 눌렀을 때만 앱을 연다. `window.open`이나 새 탭으로 바꾸지 않는다. Claude와 ChatGPT는 주소의 `q`로 질문을 채우고, Gemini는 그런 주소가 없어 복사한 질문을 붙여 넣는다. 질문은 늘 함께 복사하고, 공유 시트로도 보낼 수 있다.
- **오늘의 추천**: 이 원두로 좋았던 기록, 새로 맞춘 분쇄도, 마신 지 오래된 정도, 계절, 시간대(늦으면 원두를 적게 쓰는 쪽)로 점수를 매기고 까닭을 함께 보여 준다.
- **주문할 날**: 떨어질 날에서 `볶는 하루 + max(배송일, 쉬는 날)`을 뺀다. 배송되는 동안에도 원두가 쉬기 때문이다. 쉬는 날은 라이트 7일, 미디엄 5일, 다크 3일, 마시기 좋은 때는 볶은 뒤 28일까지로 둔 일반적인 기준이다([Simon and Bearns](https://simonandbearns.coffee/en/blogs/kaffeeblog/coffee-degassing-how-long-to-rest-filter-coffee-and-espresso), [Seattle Coffee Gear](https://www.seattlecoffeegear.com/blogs/learning-center/coffee-freshness-roast-dates-degassing)).
- **완성 시각 예약**: 계획 시간에 분쇄·가열·배수 시간을 더해 거꾸로 센다. 처음엔 90초, 끝까지 잰 기록이 2잔 이상이면 그 가운데 값이다.

## 커뮤니티 레시피

`src/community.js`가 `https://collective-api.xbloom.com`에서 Studio용 커피 레시피 목록을 한 번 받아(약 2천 건, 압축해서 170KB) 화면이 열려 있는 동안만 들고 있는다. 로그인이 필요 없고, 원두 정보나 계정 정보는 보내지 않는다. 비공식 API라 언제든 바뀔 수 있으며, 실패하면 공유 링크를 붙여 넣는 길을 안내한다.

- 산지는 영어, 중국어, 일본어, 지역 이름이 섞여 있어 나라 이름으로 모으고, 가공도 다섯 가지로 모은다. 서버의 거르기는 믿을 수 없어 쓰지 않는다.
- 산지와 가공이 모두 같은 것, 산지, 배전도 순서로 고르고 같으면 좋아요가 많은 쪽을 먼저 보여 준다.
- 가져오기는 공유 링크 가져오기(`importSharedLink`)를 그대로 쓴다. 계정에 등록하지 않는다. 남이 쓴 글자는 모두 `esc`를 거친다.

## XBRW++ 연동

[XBRW++](https://github.com/hessius/XBRW)는 아이폰에서 xBloom Studio에 직접 연결하는 무료 앱이다. 코드는 가져오지 않고 공개된 형식만 쓴다.

- 보내기: 공유 링크가 있는 레시피 상세의 ‘XBRW++로 열기’가 `xbrw://import?v=1&share=…` 링크를 연다. 그 앱이 xBloom 서버에서 레시피를 읽으므로 우리 쪽 버전(바꾼 분쇄도와 물)은 넘어가지 않는다. 쓰는 원두의 이름과 배전도, 가공 등은 함께 넘긴다.
- 받기: `#journal`에서 그 앱이 내보낸 JSON(version 1)을 고르면 `fromXbrw`가 기록 한 잔으로 바꾼다. 같은 파일을 다시 골라도 겹치지 않는다. 별점은 우리 맛 질문과 뜻이 달라 옮기지 않는다.

## 전체 백업

`#journal`의 ‘전체 백업 파일 저장’이 이 브라우저의 데이터 전부를 글 파일 하나(`brew-날짜.txt`, 내용은 JSON)로 만든다. 서버를 거치지 않는다. 아이폰은 앱 안 브라우저가 내려받기를 못 해서 공유 시트로, 안드로이드와 컴퓨터는 바로 내려받는다. 다른 기기에서는 홈페이지를 열고 그 파일을 고른다. 페이지는 저장이 됐는지 알 수 없어서 사용자에게 묻고, ‘네’라고 할 때만 보관한 날을 적는다.

- 담는 것: 원두(향미 노트 포함), 추출 기록(느낀 맛 포함), 맛 대결, 상품 캡처, 가져온 레시피, 앱 링크, 추출 확인, 레시피 버전, 설정. 원두와 기록의 새 필드는 `makeBean`, `makeBrew`에 더하면 저절로 들어간다. **로그인 토큰(`brew-xbloom-session`)은 담지 않는다.** 걸어 둔 예약과 진행 중인 추출, 맛 대결도 담지 않는다.
- 파일을 고르면 `readBackup`이 만든 때와 개수를 먼저 보여 준다. ‘더하기’는 없는 것만 더하고(`merge`, `mergeExtras`, `BrewShots.take`), 설정은 비어 있는 브라우저에서만 옮긴다. ‘통째로 바꾸기’는 지금 저장값을 `brew-undo`에 글자 그대로 남긴 뒤 바꾸며, 한 번 되돌릴 수 있다. 캡처는 바꿀 때도 지우지 않는다.
- 형식이 맞지 않는 레시피와 사진은 빼고 몇 개인지 알린다.
- 글로 복사하기와 아이폰 단축어(`shortcuts://run-shortcut?name=브루 보관&input=clipboard`, 사용자가 한 번 만든다)는 클립보드를 거쳐서 캡처를 뺀다.
- 일주일 넘게 보관하지 않았고 새 기록이 있으면 첫 화면에서 알린다.

## 계정 연동 및 보안

`src/account.js`가 브라우저에서 xBloom 서버(`https://client-api.xbloom.com`)로 직접 로그인하고 등록한다. 비밀번호는 저장하지 않으며, **로그인 상태 유지**를 켜면 세션 토큰(`memberId`, `token`)만 `localStorage`(`brew-xbloom-session`)에 보관해 재로그인 없이 유지되고 로그아웃 또는 만료 시 즉시 삭제된다. `src/index.html`의 Strict CSP(`default-src 'none'; script-src 'self'; connect-src https://client-api.xbloom.com https://collective-api.xbloom.com`)와 외부 스크립트 배제 원칙을 유지한다.

## 글꼴

`src/fonts/brew-sans.woff2`는 [Pretendard](https://github.com/orioncactus/pretendard) 1.3.9(OFL-1.1)에서 이 페이지에 쓰는 글자만 남긴 것이다. 새 글자를 쓰면 빌드가 멈추고 빠진 글자를 알려 준다. `pip install fonttools brotli` 후 npm `pretendard`의 `PretendardVariable.woff2`로 다시 만든다.

```bash
python3 src/fonts/subset.py <PretendardVariable.woff2>
```

## CI/CD 및 배포

- `.github/workflows/ci-deploy.yml`: PR과 `main` 푸시마다 JS/Python 테스트와 `python3 build.py`를 자동 실행하고, `main` 반영 시 `dist/`를 GitHub Pages로 자동 배포한다.
- 수동 배포가 필요할 때는 기존 `./publish.sh`도 그대로 사용할 수 있다.

## 브라우저 저장소

`brew-links`(예전 값, 읽기만 함), `brew-links-v2`(링크와 검증 상태), `brew-extracted`(머신 추출 확인), `brew-last`(마지막으로 고른 레시피), `brew-skin-v2`(디자인 스킨), `brew-kiosk-pins`(거치 빠른 추출 3슬롯), `brew-ble-log`(BLE 실행 기록), `brew-custom-recipes`(가져온 계정·공유·AI 레시피), `brew-xbloom-session`(로그인 유지 세션 토큰), `brew-schedule`(걸어 둔 예약의 시각과 이름, 새로고침으로 풀렸는지 알리는 용도).

기록과 원두: `brew-beans`(봉투), `brew-journal`(추출 기록 300잔, 물줄기는 최근 40잔), `brew-bean-prefs`(쓰는 원두, 배송일), `brew-unsure`(머신이 값을 보내지 않아 나왔는지 물어볼 추출), `brew-pending-buy`(다녀온 판매처), `brew-reading`(레시피를 고르는 중인 원두), `brew-duel`·`brew-duels`(진행 중인 맛 대결과 전적), `brew-live`(내리는 중인 잔. 화면이 꺼지면 ‘끝 확인 못 함’으로 남긴다). `brew-versions`(레시피마다 바꾼 값과 기본 버전), `brew-grinds`(예전 분쇄 가이드 값. 열 때 버전으로 옮기고 비운다), `brew-backup`(마지막으로 보관한 때), `brew-undo`(통째로 바꾸기 전의 저장값). 모두 이 브라우저에만 있다.
