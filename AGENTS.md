# 브루 레시피 작업 안내 (AI 개발자용)

지훈이 아이폰(Bluefy)과 xBloom Studio로 커피를 내릴 때 쓰는 정적 홈페이지다. 배포 주소는 https://daily-jh.github.io/brew-recipes/ 이고, `main`에 병합하면 바로 배포된다. 기능은 [README.md](README.md), 지금 색과 토큰은 [DESIGN.md](DESIGN.md)에 있다.

## 디자인을 새로 할 때

지금 겉모습은 임시다. **배치, 색, 글꼴 크기, 그림, 움직임, 스킨 구성은 모두 마음대로 바꿔도 된다.** 기능과 계산은 그대로 둔다.

| 고칠 곳 | 내용 |
|---|---|
| `src/style.css` | 모든 CSS |
| `src/index.html` | 뼈대, 메뉴, 시트, 알림 띠 |
| `src/app.js` | 화면 HTML: `list`(첫 화면) `detail` `aiStudioPage` `schedulePage` `kioskPage` `connect` `account` `renderNight` |
| `src/screens.js` | 화면 HTML: `livePage` `blindPage` `journalPage` `backupPage` `beansPage`(원두 목록은 `listBox`) `duelPage` `monthPage` 와 그 안의 조각 |
| `src/machine.js` | 화면 HTML: `checkBox` `stepRow` `careBox` (머신 점검과 청소) `slotBox` (머신 A·B·C에 넣기) |
| `src/live.js` | 그림만: `server`(컵) `fill` `chart`(계획과 실제) |

고치지 않는 곳: `src/ble.js` `src/grind.js` `src/flavor.js` `src/taste.js` `src/bean-list.js` `src/journal.js` `src/shots.js` `src/backup.js` `src/sync.js` `src/logic.js` `src/ai.js` `src/account.js` `src/ledger.py` `src/register.py`, `src/live.js`의 `createTracker`와 `rehearse`, `src/machine.js`의 `tests`와 위쪽 계산, 그리고 `dist/` `notebook/`(빌드 결과).

### 이름을 바꾸면 기능이 멈추는 것

누름과 입력은 `data-*` 속성과 `id`로 찾는다. 태그, 클래스, 위치는 바꿔도 되지만 이 속성은 남긴다. `tests/hooks.test.js`가 빠진 것을 알려 준다.

- 저울 값은 1초에 여러 번 온다. 추출 중에는 화면을 다시 그리지 않고 `#live-head` `#live-sub` `#live-cup` `#live-water` `#live-time` `[data-step]` `.versus-box` `.server [data-fill]`, 거치 화면의 `[data-live]` `#kiosk-weight`, 머신 점검의 `#check-live`만 고친다.
- 아래 선택자는 클래스로 찾는다: `.curve` `.pour` `.hero-card` `.versus-box` `.server` `.sheet-body` `.sheet-head` `.grabber` `.night-inner` `.night-clock` `.night-date` `.scan`
- `비상 정지`(`data-ble-stop`)는 추출 중과 거치, 야간, 머신 점검 화면에서 늘 한 번에 누를 수 있어야 한다.
- 맛 대결 중(`blindPage`, `hidden(b)`)에는 레시피 이름, 색, 물량, 물줄기가 보이면 안 된다.

### 지켜야 하는 것

- 외부 스크립트, CDN, 외부 글꼴을 쓰지 않는다. CSP를 풀지 않는다. 비밀번호를 입력하는 화면이 있기 때문이다. 이미지는 `src/img/`에 넣는다.
- 새 한글 글자를 쓰면 빌드가 멈춘다. README의 ‘글꼴’대로 다시 만든다.
- 390px 폰에서 가로로 넘치지 않고, 글자는 12px 이상, 본문 대비 4.5:1 이상, 누르는 곳은 40px 이상.
- `prefers-reduced-motion`이면 움직임을 끈다. 보조 기기용 `aria-*`를 지우지 않는다.
- `DESIGN.md`의 표를 바꾸면 `tests/design.test.js`도 새 토큰에 맞춘다. 이 둘은 지금 디자인의 기록이지 지켜야 할 규칙이 아니다.

### 지훈의 취향

- 색 하나에 뜻 하나. 같은 정보와 같은 입구를 겹치지 않는다. 결론을 먼저 쓰고 설명은 접는다. 화면마다 주 버튼은 하나.
- 폰은 아래 메뉴. 네이버처럼 익숙하고 편한 사용성을 좋아한다.
- 시안 가운데 물줄기 그래프를 골랐다.
- 크레마 바탕에 갈색 단추와 층층이 칠한 유리 서버를 크게 놓은 첫 화면은 마음에 들어 하지 않았다. 되살리지 않는다.

## 확인하고 올리기

```bash
python3 build.py
node --test tests/*.test.js
python3 -m unittest tests/test_build.py
python3 -m http.server -d dist 8000
```

머신이 없어도 레시피 상세의 ‘추출 과정 미리 보기’로 실시간 화면을 볼 수 있다. `dist/`도 함께 커밋하고, 병합하기 전에 지훈에게 화면을 보여 준다.
