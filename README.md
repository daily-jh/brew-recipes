# 지훈의 브루 레시피

`src/ledger.py`가 유일한 원장이다. 값을 바꾸면 `python3 build.py`로 `dist/`(홈페이지, 개별 JSON, PC ZIP, 거치 예약 화면)와 `notebook/`(Colab)을 함께 다시 만든다. `dist/`와 `notebook/`은 직접 고치지 않는다.

- 노트북을 다시 만들었다면 Google Drive에 새 파일로 올리고 `COLAB_URL`의 ID를 바꾼 뒤 다시 빌드한다(현재 `xBloom_레시피_등록_v2.ipynb`). 지문이 다르면 홈페이지가 결과를 받지 않는다.
- `theName`은 계정의 기존 항목을 찾는 열쇠이므로 바꾸지 않는다.
- 검사: `node --test tests/*.test.js` 및 `python3 -m unittest tests/test_build.py` (비공식 CLI 전체 검사 시 `XBLOOM_CLI=<비공식 CLI 폴더> python3 -m unittest discover tests`)

## 주요 화면과 디자인 스킨

- **3종 디자인 스킨**: 상단 바 또는 거치 화면에서 `스튜디오`(애플·구글·네이버 스타일 라이트), `포레스트`(시그니처 크림·딥그린), `OLED`(야간 거치용 딥블랙) 스킨을 전환할 수 있으며 `localStorage`(`brew-skin`)에 저장된다.
- **주요 경로**:
  - `#` — 프로 대시보드(KPI 요약 스트립, 인페이지 검색 필터, 선택 레시피 히어로, 호버 텔레메트리 + 2종 레시피 물줄기 오버레이 비교, 기본/내 계정·AI 필터, 푸어 순서, 원두 바로가기)
  - `#<slug>` — 레시피 상세(용량 스케일러 `×0.75 / ×1.0 / ×1.25`, BLE 바로 추출, 예약 이동, AI 맛 조정, 2종 비교, 추출 확인)
  - `#ai` — AI 스튜디오(원두→Claude/ChatGPT/Gemini 프롬프트 원클릭 연동, xBloom 공유 링크·AI JSON 즉시 가져오기, 맛 피드백 즉시 미세조정)
  - `#schedule` — 아이폰 단독 예약 추출 허브(자연어 예약 파서, Bluefy 야간 거치 자동 예약, iOS 단축어 `bluefy://` 1탭 자동화, 기존 PC bleUI 2.5.0 연동)
  - `#kiosk` — 거치식 대시보드 v2(`xBloom-bleUI 2.5.0` 구조 차용: 빠른 추출 3슬롯, 온수 `40–95°C`, 실시간 저울·영점, 1탭 비상 정지, 야간 OLED 시계 대기 화면)
  - `#beans` — AI 레시피 생성 및 로스터리 필터/검색 디렉토리
  - `#account` / `#connect` — 로그인 없이 공유 링크(`share-h5.xbloom.com`) 레시피 가져오기, xBloom 계정 로그인 시 내 계정의 다른 레시피 일괄/개별 대시보드 가져오기, Colab/JSON 결과 연결

## 아이폰 단독 자동화 (PC · 서버 없이)

`src/ble.js`가 xBloom Studio BLE 프로토콜(`0000e0ff-3c17-d293-8e48-14fe2e4da212`, `FFE1`/`FFE2`, CRC-16/KERMIT)을 브라우저에서 직접 구현한다. 바이트 규격은 `tests/ble-golden.json`과 한 글자도 다르지 않아야 한다. 이 파일은 [xBloom-bleUI](https://github.com/ennemate/xBloom-bleUI)의 프로토콜 코드로 만든 기준값이며, 테스트가 실패하면 기준값이 아니라 `ble.js`를 고친다. `0x42`를 보내는 순간 추출이 시작된다.

1. **Bluefy 야간 거치 완전 자동**: 아이폰 무료 앱 **Bluefy – Web BLE Browser**에서 홈페이지를 열고 `#schedule`에서 xBloom Studio를 연결한 뒤 시각·레시피·준비 체크리스트를 확인해 예약을 시작한다. `Bluefy`의 화면 꺼짐 방지 기능과 야간 OLED 시계 화면으로 대기하다가 **T-30초** 연결·물/원두 상태 점검 후 정각에 추출 명령을 보낸다(전송과 준비 확인에 5~15초가 걸린다). 준비 확인 한 번에 추출은 한 번이다. 반복 예약은 매번 `준비를 마쳤어요`를 눌러야 하고, 확인이 없거나 5분 넘게 늦으면 건너뛴다. 화면을 새로고침하면 예약이 풀리며 다시 열 때 알려 준다. 아이폰 자동 잠금은 ‘안 함’으로 둔다.
2. **iOS 단축어 1탭 자동화**: 취침 중 화면을 꺼 두고 싶다면 `#schedule`의 **iOS 단축어 1탭** 탭에서 `bluefy://open?url=...` 주소를 복사해 아이폰 `단축어 → 자동화 → 특정 시간 → URL 열기`에 등록한다.
3. **기존 PC bleUI 2.5.0 예약 (선택)**: 머신 옆에 PC가 켜져 있다면 `#schedule`의 **PC bleUI 2.5.0** 탭에서 `brew-clock.html`을 내려받아 `bleUI`의 `static/`에 넣고 LAN 주소(`192.168.x.x:8000`)로 연동할 수 있다.

## 계정 연동 및 보안

`src/account.js`가 브라우저에서 xBloom 서버(`https://client-api.xbloom.com`)로 직접 로그인하고 등록한다. 비밀번호는 저장하지 않으며, **로그인 상태 유지**를 켜면 세션 토큰(`memberId`, `token`)만 `localStorage`(`brew-xbloom-session`)에 보관해 재로그인 없이 유지되고 로그아웃 또는 만료 시 즉시 삭제된다. `src/index.html`의 Strict CSP(`default-src 'none'; script-src 'self'; connect-src https://client-api.xbloom.com`)와 외부 스크립트 배제 원칙을 유지한다.

## 글꼴

`src/fonts/brew-sans.woff2`는 [Pretendard](https://github.com/orioncactus/pretendard) 1.3.9(OFL-1.1)에서 이 페이지에 쓰는 글자만 남긴 것이다. 새 글자를 쓰면 빌드가 멈추고 빠진 글자를 알려 준다. `pip install fonttools brotli` 후 npm `pretendard`의 `PretendardVariable.woff2`로 다시 만든다.

```bash
python3 src/fonts/subset.py <PretendardVariable.woff2>
```

## CI/CD 및 배포

- `.github/workflows/ci-deploy.yml`: PR과 `main` 푸시마다 JS/Python 테스트와 `python3 build.py`를 자동 실행하고, `main` 반영 시 `dist/`를 GitHub Pages로 자동 배포한다.
- 수동 배포가 필요할 때는 기존 `./publish.sh`도 그대로 사용할 수 있다.

## 브라우저 저장소

`brew-links`(예전 값, 읽기만 함), `brew-links-v2`(링크와 검증 상태), `brew-extracted`(머신 추출 확인), `brew-last`(마지막으로 고른 레시피), `brew-skin`(디자인 스킨), `brew-kiosk-pins`(거치 빠른 추출 3슬롯), `brew-ble-log`(BLE 실행 기록), `brew-custom-recipes`(가져온 계정·공유·AI 레시피), `brew-xbloom-session`(로그인 유지 세션 토큰), `brew-schedule`(걸어 둔 예약의 시각과 이름, 새로고침으로 풀렸는지 알리는 용도).
