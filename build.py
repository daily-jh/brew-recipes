#!/usr/bin/env python3
"""원장(src/ledger.py) 하나로 dist/ 와 notebook/ 을 만든다.  사용법: python3 build.py"""
import hashlib, json, shutil, sys, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))
from ledger import COLAB_URL, RECIPES  # noqa: E402

DIST, NOTEBOOK = ROOT / "dist", ROOT / "notebook"
ZIP_NAME = "xBloom_Studio_6종.zip"
BEAN_DATA = "bean-list-data.js"
PC_README = """xBloom Studio 레시피 6종 (PC용)

1. Python 3.9 이상에서  pip install cryptography
2. python register.py
3. 안내에 따라 xBloom 이메일과 비밀번호를 입력
4. 만들어진 links.json 을 홈페이지의 '결과 연결'에서 선택

계정에 같은 이름이 있으면 새로 만들지 않고 저장된 값만 비교합니다.
한 건만 등록하려면  python register.py "김승백 · 5876 (259ml)"
configs 폴더는 비공식 xBloom Recipe CLI의 create --config 입력과 같은 형식입니다.
"""


def dump(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + "\n"


def fingerprint(config):
    text = json.dumps(config, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str)
    # 15 와 15.0 이 다른 지문이 되지 않도록 숫자를 먼저 맞춘다.
    normal = json.loads(text, parse_int=float)
    text = json.dumps(normal, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def check(slug, water, config):
    poured = sum(p["volume"] for p in config["pourList"])
    total = config["dose"] * config["grandWater"]
    if poured != water or abs(total - water) > 1e-9:
        raise SystemExit(f"{slug} · 레시피 총량 {total}ml / 푸어 합계 {poured}ml / 표시 {water}ml")


def web_recipes():
    out = []
    for r in RECIPES:
        check(r["slug"], r["water"], r["config"])
        item = {**r, "fingerprint": fingerprint(r["config"])}
        if "original" in r:
            check(r["slug"] + " 원본", r["original"]["water"], r["original"]["config"])
            item["original"] = {**r["original"], "fingerprint": fingerprint(r["original"]["config"])}
        out.append(item)
    return out


def register_source(recipes):
    slim = [{k: r[k] for k in ("slug", "fingerprint", "config")} for r in recipes]
    source = (ROOT / "src/register.py").read_text(encoding="utf-8")
    marker = "RECIPES = []  # build.py 가 원장에서 채운다"
    if source.count(marker) != 1:
        raise SystemExit("register.py 의 RECIPES 자리를 찾지 못했습니다")
    return source.replace(marker, "RECIPES = " + repr(slim))


def notebook(recipes, source):
    names = ["6종 모두"] + [r["config"]["theName"] for r in recipes] + ["JSON 붙여 넣기 (한 건)"]
    code = ("#@title ▶ 레시피를 고르고 실행하세요\n"
            f'레시피 = "6종 모두" #@param {json.dumps(names, ensure_ascii=False)}\n\n{source}\n\n'
            "try:\n    main(레시피)\nexcept (Exception, SystemExit) as error:\n"
            "    print('진행이 중단되었습니다 (' + type(error).__name__ + '). 다시 실행해도 같은 이름은 새로 만들지 않습니다.')\n")
    intro = ("# xBloom 레시피 등록\n"
             "1. 아래에서 레시피를 고르세요. 그대로 두면 6종을 모두 확인합니다.\n"
             "2. ▶를 누르고 xBloom 이메일과 비밀번호를 차례로 입력하세요. Google 계정과 다를 수 있습니다.\n"
             "3. 끝나면 ‘결과 복사’를 누르고 홈페이지의 ‘결과 연결’에 붙여 넣으세요.\n\n"
             "다른 레시피는 ‘JSON 붙여 넣기 (한 건)’을 고르고, 실행 뒤 나오는 입력창에 설정 JSON을 붙여 넣으세요.\n\n"
             "계정에 같은 이름이 있으면 새로 만들지 않고 저장된 값만 비교합니다. 삭제나 덮어쓰기는 하지 않습니다. "
             "김승백 5876은 물량을 259ml로 맞춘 조정안이며, 기존 260ml 항목은 그대로 둡니다.\n\n"
             "비공식 [xBloom Recipe CLI](https://github.com/cryptofishbug/xbloom-recipe-cli)를 개인 Colab에서 실행합니다. "
             "로그인 정보는 xBloom 서버로만 전달되고 결과에는 들어가지 않습니다.")
    lines = lambda text: text.splitlines(keepends=True)
    return {
        "nbformat": 4, "nbformat_minor": 5,
        "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3"},
                     "colab": {"name": "xBloom_레시피_등록.ipynb"}},
        "cells": [
            {"cell_type": "markdown", "id": "overview", "metadata": {}, "source": lines(intro)},
            {"cell_type": "code", "id": "register", "metadata": {"cellView": "form"}, "execution_count": None,
             "outputs": [], "source": lines(code)},
        ],
    }


def main():
    recipes = web_recipes()
    for folder in (DIST, NOTEBOOK):
        shutil.rmtree(folder, ignore_errors=True)
    (DIST / "configs").mkdir(parents=True)
    NOTEBOOK.mkdir()

    (DIST / "recipes.json").write_text(dump(recipes), encoding="utf-8")
    for r in recipes:
        (DIST / "configs" / f"{r['slug']}.json").write_text(dump(r["config"]), encoding="utf-8")
        if "original" in r:
            (DIST / "configs" / f"{r['slug']}-original.json").write_text(dump(r["original"]["config"]), encoding="utf-8")

    data = json.dumps({"colab": COLAB_URL, "zip": ZIP_NAME, "recipes": recipes}, ensure_ascii=False).replace("<", "\\u003c")
    page = (ROOT / "src/index.html").read_text(encoding="utf-8").replace("__DATA__", data)
    (DIST / "index.html").write_text(page, encoding="utf-8")
    profiles = []
    for r in recipes:
        c = r["config"]
        profiles.append({
            "slug": r["slug"], "fingerprint": r["fingerprint"], "ice": r.get("ice", 0), "recipe": {
                "name": r["title"], "dose": c["dose"], "grind_size": c["grinderSize"],
                "grind_enabled": True, "grind_rpm": c["rpm"],
                "steps": [{
                    "water": p["volume"], "temp": p["temperature"], "flow": p["flowRate"],
                    "wait": p["pausing"], "pattern": {1: "center", 2: "circle", 3: "spiral"}[p["pattern"]],
                    "agitation_before": p["isEnableVibrationBefore"] == 1,
                    "agitation_after": p["isEnableVibrationAfter"] == 1,
                } for p in c["pourList"]]
            }
        })
    template = (ROOT / "src/brew-clock.html").read_text(encoding="utf-8")
    (DIST / "brew-clock.html").write_text(template.replace("__PROFILES__", json.dumps(profiles, ensure_ascii=False).replace("<", "\\u003c")), encoding="utf-8")
    for name in ("style.css", "logic.js", "ble.js", "grind.js", "ai.js", "journal.js", "flavor.js", "taste.js", "shots.js", "backup.js", "sync.js", "live.js", "beans.js", "bean-list.js", "community.js", "screens.js", "machine.js", "app.js", "schedule-link.js", "account.js"):
        shutil.copy(ROOT / "src" / name, DIST / name)
    bean_list = json.loads((ROOT / "src/bean-list.json").read_text(encoding="utf-8"))
    (DIST / BEAN_DATA).write_text("globalThis.BrewBeanData = " + json.dumps(bean_list, ensure_ascii=False, indent=1).replace("<", "\\u003c") + ";\n", encoding="utf-8")
    if (ROOT / "src/img").exists():
        shutil.copytree(ROOT / "src/img", DIST / "img")

    shutil.copytree(ROOT / "src/fonts", DIST / "fonts", ignore=shutil.ignore_patterns("*.py", "glyphs.txt"))
    drawn = set((ROOT / "src/fonts/glyphs.txt").read_text(encoding="utf-8"))
    # 원두 이름은 매주 바뀌므로 글꼴에 없는 글자는 기기 글꼴로 보인다.
    pages = [f for f in [DIST / "index.html", *DIST.glob("*.js")] if f.name != BEAN_DATA]
    missing = {c for f in pages for c in f.read_text(encoding="utf-8") if "가" <= c <= "힣"} - drawn
    if missing:
        raise SystemExit(f"글꼴에 없는 글자: {''.join(sorted(missing))}  (README의 '글꼴'대로 다시 만드세요)")
    (DIST / ".nojekyll").touch()

    source = register_source(recipes)
    (NOTEBOOK / "xBloom_레시피_등록.ipynb").write_text(json.dumps(notebook(recipes, source), ensure_ascii=False, indent=1), encoding="utf-8")
    pc = source + "\n\nif __name__ == '__main__':\n    main(sys.argv[1] if len(sys.argv) > 1 else ALL)\n"
    # 날짜와 압축 방식을 고정해 내용이 같으면 파일도 같게 한다. CI가 dist/ 를 다시 만들어 비교한다.
    entries = {"README.txt": PC_README, "register.py": pc, **{f"configs/{r['slug']}.json": dump(r["config"]) for r in recipes}}
    with zipfile.ZipFile(DIST / ZIP_NAME, "w") as z:
        for name, text in entries.items():
            z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), text)
    print(f"레시피 {len(recipes)}종, 푸어 {sum(len(r['config']['pourList']) for r in recipes)}개")


if __name__ == "__main__":
    main()
