# 지훈의 브루 레시피

`src/ledger.py`가 유일한 원장이다. 값을 바꾸면 `python3 build.py`로 `dist/`(홈페이지, 개별 JSON, PC ZIP)와 `notebook/`(Colab)을 함께 다시 만든다. `dist/`와 `notebook/`은 직접 고치지 않는다.

- 노트북을 다시 만들었다면 Google Drive에 새 파일로 올리고 `COLAB_URL`의 ID를 바꾼 뒤 다시 빌드한다(현재 `xBloom_레시피_등록_v2.ipynb`). 지문이 다르면 홈페이지가 결과를 받지 않는다.
- `theName`은 계정의 기존 항목을 찾는 열쇠이므로 바꾸지 않는다.
- 검사: `XBLOOM_CLI=<비공식 CLI 폴더> python3 -m unittest discover tests` 후 `node --test tests/*.test.js`

## 계정 연동

`src/account.js`가 브라우저에서 xBloom 서버로 직접 로그인하고 등록한다(비공식 CLI와 같은 요청). 비밀번호와 세션은 저장하지 않는다. 비밀번호를 입력받는 페이지이므로 `index.html`의 CSP를 유지하고 외부 스크립트를 넣지 않는다. 판정 규칙은 Colab용 `src/register.py`와 같게 유지한다.

## 화면

- 색은 뜻 하나씩만 맡는다: 파랑은 물, 녹색은 누를 수 있는 것과 정상, 주황은 확인 필요.
- 첫 화면은 검색, 바로가기, 마지막으로 고른 레시피, 목록, 계정, 원두 칸으로 나눈다. 검색 대상과 바로가기는 `app.js`의 `INDEX`와 `SHORTCUTS`. 주소는 `#<slug>` 상세, `#account` 계정 연동, `#connect` 결과 연결, `#beans` 원두, `#schedule` 고른 레시피의 예약 칸.

## 글꼴

`src/fonts/brew-sans.woff2`는 [Pretendard](https://github.com/orioncactus/pretendard) 1.3.9(OFL-1.1)에서 이 페이지에 쓰는 글자만 남긴 것이다. 새 글자를 쓰면 빌드가 멈추고 빠진 글자를 알려 준다. `pip install fonttools brotli` 후 npm `pretendard`의 `PretendardVariable.woff2`로 다시 만든다.

`python3 src/fonts/subset.py <PretendardVariable.woff2>`

## 배포

커밋한 뒤 `./publish.sh`를 실행하면 `dist/`가 `gh-pages` 브랜치로 올라가고 https://daily-jh.github.io/brew-recipes/ 에 반영된다.

## dist/recipes.json

레시피 배열. 항목마다 `slug`, `title`(화면 이름), `tag`, `water`(총 추출수 ml), `ice`(서버에 담는 얼음 g, 있을 때만), `notes`, `fingerprint`(설정 지문), `config`, 선택적으로 `original`(조정 전 이력, 등록에 쓰지 않음).

`config`는 CLI 입력 형식이다. `dose` g, `grandWater`는 비율의 뒤 숫자, `grinderSize`, `rpm`, `cupType` 2=Omni, `pourList[]`는 `volume` ml, `temperature` °C, `flowRate` ml/s, `pattern` 1 중앙/2 원형/3 나선, `pausing` 해당 푸어가 끝난 뒤 쉬는 초, `isEnableVibrationBefore/After` 1 켬/2 끔.

## 브라우저 저장소

`brew-links`(예전 값, 읽기만 함), `brew-links-v2`(링크와 검증 상태), `brew-extracted`(머신 추출 확인), `brew-last`(마지막으로 고른 레시피).
