import argparse, base64, contextlib, getpass, hashlib, html, importlib.util
import io, json, sys, tempfile, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ALL = '6종 모두'
PASTE = 'JSON 붙여 넣기 (한 건)'
RECIPES = []  # build.py 가 원장에서 채운다
MODULES = {
    'xbloom_client': ('1031b10d57fa821b442f3cb497f1ba4b9f86a569', 'b03f2f5eb8b831f437f3bfe44636c9c5fa0ece13450beaa9d1e87c5f9e7c2b0a'),
    'recipe_maker': ('eecf3e212388fb1db60fac2b4e998ba71b8dbcbf', 'b6ad8150ae3ca9c3003f92ada742119bc7ceefb986d2695c516897e0e37d45d8'),
}
FIELDS = {'dose': '원두량', 'grandWater': '비율', 'grinderSize': '분쇄도', 'rpm': 'RPM', 'cupType': '컵', 'isEnableBypassWater': '가수'}
POUR_FIELDS = {'volume': '물량', 'temperature': '온도', 'flowRate': '유속', 'pattern': '패턴', 'pausing': 'Pause',
               'isEnableVibrationBefore': '전 진동', 'isEnableVibrationAfter': '후 진동'}
LABELS = {'created': '신규 저장 · 값 일치', 'matched': '기존 값 일치', 'mismatch': '값 확인 필요',
          'duplicate': '같은 이름이 여러 개', 'pending': '저장 확인 중', 'unreadable': '저장된 값 조회 실패', 'failed': '등록 실패'}
PAGE_SIZE = 100  # CLI 가 한 번에 읽는 목록 크기


def download(name, blob, checksum):
    """검토한 버전과 지문이 같은 파일만 받는다. 한쪽 주소가 막히거나 바뀌면 다른 쪽을 쓴다."""
    repo = 'cryptofishbug/xbloom-recipe-cli'
    sources = [(f'https://raw.githubusercontent.com/{repo}/HEAD/{name}.py', lambda body: body),
               (f'https://api.github.com/repos/{repo}/git/blobs/{blob}', lambda body: base64.b64decode(json.loads(body)['content']))]
    for url, decode in sources:
        try:
            with urllib.request.urlopen(url, timeout=25) as response:
                data = decode(response.read())
        except Exception:
            continue
        if hashlib.sha256(data).hexdigest() == checksum:
            return data
    raise ValueError('CLI 파일 확인 실패')


def load_cli(folder):
    for name, (blob, checksum) in MODULES.items():
        data = download(name, blob, checksum)
        path = folder / (name + '.py')
        path.write_bytes(data)
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    sys.modules['xbloom_client'].AUTH_FILE = folder / 'session'
    return sys.modules['recipe_maker']


class Rejected(RuntimeError):
    """서버가 요청을 분명히 거절했다."""


def invoke(action, **fields):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        status = action(argparse.Namespace(**fields))
    if status != 0:
        raise Rejected(err.getvalue().strip()[:200] or '사유 없음')
    return out.getvalue()


def read_list(cli):
    rows = json.loads(invoke(cli.cmd_list, json=True)).get('list')
    if not isinstance(rows, list):
        raise ValueError('목록 형식이 다릅니다')
    return rows


def same(a, b):
    try:
        return abs(float(a) - float(b)) < .005
    except (TypeError, ValueError):
        return a == b


def show(value):
    try:
        return format(float(value), '.4f').rstrip('0').rstrip('.')
    except (TypeError, ValueError):
        return '없음' if value is None else str(value)


def differences(config, saved):
    """원장과 저장값의 차이를 문장으로 돌려준다. 빈 목록이면 일치."""
    found = [f'{label} {show(config[key])} → 저장값 {show(saved.get(key))}'
             for key, label in FIELDS.items() if not same(config[key], saved.get(key))]
    pours = saved.get('pourList') or []
    if len(pours) != len(config['pourList']):
        return found + [f'푸어 {len(config["pourList"])}개 → 저장값 {len(pours)}개']
    for number, (want, got) in enumerate(zip(config['pourList'], pours), 1):
        found += [f'{number}차 {label} {show(want[key])} → 저장값 {show(got.get(key))}'
                  for key, label in POUR_FIELDS.items() if not same(want[key], got.get(key))]
    if not found:
        total, poured = float(saved['dose']) * float(saved['grandWater']), sum(float(p['volume']) for p in pours)
        if abs(total - poured) >= .005:
            found.append(f'레시피 총량 {show(total)}ml / 푸어 합계 {show(poured)}ml')
    return found


def official(link):
    try:
        u = urllib.parse.urlsplit(link or '')
    except ValueError:
        return False
    return (u.scheme == 'https' and u.netloc == 'share-h5.xbloom.com' and u.path in ('', '/')
            and bool(urllib.parse.parse_qs(u.query).get('id')))


def inspect(cli, row, config):
    """(상태, 링크, 설명). 상태는 matched / mismatch / unreadable."""
    link, note = row.get('shareRecipeLink') or '', ''
    if official(link):
        try:
            shared = json.loads(invoke(cli.cmd_fetch, share_id=link, json=True)).get('recipeVo') or {}
            if shared:
                diff = differences(config, shared)
                return ('mismatch', '', ' · '.join(diff)) if diff else ('matched', link, '')
        except Exception:
            pass
        note = '공유 링크 조회 실패. 잠시 뒤 다시 실행하면 링크를 받을 수 있어요'
    if not row.get('pourList'):
        return 'unreadable', '', '목록에 푸어 값이 없어 비교하지 못했어요'
    diff = differences(config, row)
    if diff:
        return 'mismatch', '', ' · '.join(diff)
    return 'matched', '', note or '공식 링크가 아직 없어요. xBloom 앱의 공유 메뉴에서 만들 수 있어요'


def register_one(cli, folder, recipe, wait=time.sleep):
    config, name = recipe['config'], recipe['config']['theName']
    find = lambda rows: [r for r in rows if r.get('theName') == name]
    rows = read_list(cli)
    found, created = find(rows), False
    if not found:
        if len(rows) >= PAGE_SIZE:
            return 'unreadable', '', f'계정 레시피가 {PAGE_SIZE}개 이상이라 같은 이름이 있는지 다 확인하지 못했어요. 새로 만들지 않았어요'
        path = folder / f'{recipe["slug"]}.json'
        path.write_text(json.dumps(config, ensure_ascii=False), encoding='utf-8')
        try:
            invoke(cli.cmd_create, config=str(path), json=False)
        except Rejected as error:
            return 'failed', '', f'서버가 저장을 거절했어요 ({error})'
        except Exception:
            pass  # 응답만 끊겼을 수 있으므로 목록에서 확인한다
        created = True
        for seconds in (0, 2, 4, 8):
            wait(seconds)
            try:
                found = find(read_list(cli))
            except Exception:
                continue
            if found:
                break
        else:
            return 'pending', '', '저장 요청은 보냈지만 목록에 아직 없어요. 앱에서 확인한 뒤 다시 실행해 주세요'
    if len(found) > 1:
        return 'duplicate', '', f'계정에 같은 이름이 {len(found)}개 있어 자동으로 고르지 않았어요. 앱에서 하나만 남겨 주세요'
    status, link, detail = inspect(cli, found[0], config)
    return ('created' if created and status == 'matched' else status), link, detail


def register(cli, folder, recipes, wait=time.sleep):
    results = []
    for recipe in recipes:
        name = recipe['config']['theName']
        print('확인 중 · ' + name, flush=True)
        try:
            status, link, detail = register_one(cli, folder, recipe, wait)
        except Exception as error:
            status, link, detail = 'failed', '', f'목록을 읽지 못했어요 ({type(error).__name__}). 다시 실행해 주세요'
        results.append({'slug': recipe['slug'], 'name': name, 'fingerprint': recipe['fingerprint'],
                        'status': status, 'url': link, 'detail': detail})
        print('  ' + LABELS[status] + (' · ' + detail if detail else ''), flush=True)
    # 이메일, 회원 번호, 세션은 결과에 넣지 않는다.
    return {'format': 'jh-brew-links', 'version': 2,
            'checkedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'results': results}


def result_html(report, connect=True):
    esc = lambda text: html.escape(str(text), quote=True)
    rows = ''
    for r in report['results']:
        good = r['status'] in ('created', 'matched')
        rows += (f'<li style="padding:12px 0;border-top:1px solid #d9d2c1"><b>{esc(r["name"])}</b><br>'
                 f'<span style="color:{"#1f4d3a" if good else "#a3341c"}">{esc(LABELS[r["status"]])}</span>'
                 + (f'<br><small>{esc(r["detail"])}</small>' if r['detail'] else '')
                 + (f'<br><a target="_blank" rel="noopener" href="{esc(r["url"])}" style="display:inline-block;padding:10px 0;'
                    f'color:#1f4d3a;font-weight:700">xBloom에서 열기</a>' if r['url'] else '') + '</li>')
    if not connect:
        return f'<ul style="font:16px/1.5 -apple-system,sans-serif;max-width:560px;background:#f7f1e3;color:#22261f;padding:16px;border-radius:12px;list-style:none;margin:0">{rows}</ul>'
    code = esc(json.dumps(report, ensure_ascii=False, separators=(',', ':')))
    return ('<div style="font:16px/1.5 -apple-system,sans-serif;max-width:560px;background:#f7f1e3;color:#22261f;padding:16px;border-radius:12px">'
            f'<ul style="list-style:none;margin:0;padding:0">{rows}</ul>'
            '<p><b>홈페이지에 연결하기</b><br>아래 버튼으로 복사한 뒤, 홈페이지의 ‘결과 연결’에 붙여 넣으세요.</p>'
            f'<textarea id="brew-code" readonly rows="3" style="width:100%;box-sizing:border-box;font-size:16px">{code}</textarea>'
            '<button style="width:100%;min-height:48px;margin-top:8px;border:0;border-radius:10px;background:#1f4d3a;color:#fff;font-size:17px" '
            'onclick="const t=document.getElementById(\'brew-code\');t.focus();t.setSelectionRange(0,t.value.length);'
            'const ok=document.execCommand(\'copy\');this.textContent=ok?\'복사했어요\':\'위 글자를 길게 눌러 복사하세요\'">결과 복사</button></div>')


def pasted_recipe(text):
    """붙여 넣은 CLI 설정 한 건을 검사한다. 어긋나면 사유를 담은 ValueError."""
    try:
        raw = json.loads(text)
    except ValueError:
        raise ValueError('JSON을 읽지 못했어요. 처음부터 끝까지 복사했는지 확인해 주세요') from None
    if not isinstance(raw, dict) or not isinstance(raw.get('pourList'), list) or not raw['pourList']:
        raise ValueError('레시피 설정 한 건이 아니에요')

    def number(source, key, label, low, high):
        value = source.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
            raise ValueError(f'{label} 값을 확인해 주세요 ({show(value)})')
        return value

    def choice(source, key, label, allowed):
        if source.get(key) not in allowed:
            raise ValueError(f'{label} 값을 확인해 주세요 ({show(source.get(key))})')
        return source[key]

    name = raw.get('theName')
    if not isinstance(name, str) or not name.strip():
        raise ValueError('레시피 이름이 없어요')
    if name.strip() in [r['config']['theName'] for r in RECIPES]:
        raise ValueError('기본 6종과 이름이 같아요. 이름을 바꿔 주세요')
    config = {
        'theName': name.strip(), 'dose': number(raw, 'dose', '원두량', 1, 100), 'grandWater': number(raw, 'grandWater', '비율', 1, 50),
        'grinderSize': number(raw, 'grinderSize', '분쇄도', 1, 100), 'rpm': number(raw, 'rpm', 'RPM', 1, 200),
        'cupType': choice(raw, 'cupType', '컵', (2,)), 'adaptedModel': choice(raw, 'adaptedModel', '기종', (1,)),
        'isEnableBypassWater': 2, 'bypassVolume': 0, 'isSetGrinderSize': 1, 'pourList': [],
    }
    if raw.get('isEnableBypassWater', 2) != 2:
        raise ValueError('가수가 켜진 레시피는 등록하지 않아요')
    for i, p in enumerate(raw['pourList'], 1):
        if not isinstance(p, dict):
            raise ValueError(f'{i}차 푸어 형식을 확인해 주세요')
        config['pourList'].append({
            'theName': 'Bloom' if i == 1 else f'Pour{i - 1}',
            'volume': number(p, 'volume', f'{i}차 물량', 1, 1000), 'temperature': number(p, 'temperature', f'{i}차 온도', 1, 100),
            'flowRate': number(p, 'flowRate', f'{i}차 유속', .1, 10), 'pattern': choice(p, 'pattern', f'{i}차 패턴', (1, 2, 3)),
            'pausing': number(p, 'pausing', f'{i}차 Pause', 0, 600),
            'isEnableVibrationBefore': choice(p, 'isEnableVibrationBefore', f'{i}차 전 진동', (1, 2)),
            'isEnableVibrationAfter': choice(p, 'isEnableVibrationAfter', f'{i}차 후 진동', (1, 2)),
        })
    total, poured = config['dose'] * config['grandWater'], sum(p['volume'] for p in config['pourList'])
    if abs(total - poured) >= .005:
        raise ValueError(f'레시피 총량 {show(total)}ml / 푸어 합계 {show(poured)}ml')
    return {'slug': 'pasted', 'fingerprint': '', 'config': config}


def deliver(report):
    good = sum(r['status'] in ('created', 'matched') for r in report['results'])
    print(f'\n계정에서 설정까지 확인한 레시피 {good}/{len(report["results"])}개')
    if report['results'][0]['slug'] == 'pasted':
        # 홈페이지의 6종에 없는 레시피이므로 연결용 결과는 만들지 않는다.
        if 'google.colab' in sys.modules:
            from IPython.display import HTML, display
            display(HTML(result_html(report, connect=False)))
        elif report['results'][0]['url']:
            print('xBloom에서 열기: ' + report['results'][0]['url'])
        return
    path = Path('links.json')
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    if 'google.colab' not in sys.modules:
        print(f'결과 파일: {path.resolve()}\n홈페이지의 ‘결과 연결’에서 이 파일을 선택하세요.')
        return
    from IPython.display import HTML, display
    display(HTML(result_html(report)))
    try:
        from google.colab import files
        files.download(str(path))
    except Exception:
        print('결과 파일을 내려받지 못했습니다. 위의 ‘결과 복사’를 사용해 주세요.')


def main(choice=ALL):
    if choice == PASTE:
        try:
            recipes = [pasted_recipe(input('설정 JSON을 붙여 넣고 Enter: '))]
        except ValueError as error:
            print(f'등록하지 않았습니다. {error}')
            return
        c = recipes[0]['config']
        print(f"{c['theName']} · {show(c['dose'])}g · {show(c['dose'] * c['grandWater'])}ml · 푸어 {' / '.join(show(p['volume']) for p in c['pourList'])}ml")
    else:
        recipes = [r for r in RECIPES if choice in (ALL, r['config']['theName'])]
    if not recipes:
        print('고른 레시피를 찾지 못했습니다: ' + choice)
        return
    with tempfile.TemporaryDirectory(prefix='coffee_') as tmp:
        folder = Path(tmp)
        cli = load_cli(folder)
        print(f'{len(recipes)}종을 확인합니다. 계정에 같은 이름이 있으면 새로 만들지 않고 값만 비교합니다.', flush=True)
        email = getpass.getpass('xBloom 이메일을 입력한 뒤 Enter: ').strip()
        password = getpass.getpass('xBloom 비밀번호를 입력한 뒤 Enter: ')
        if not email or not password:
            print('입력이 비어 있어 종료했습니다.')
            return
        try:
            invoke(cli.cmd_login, email=email, password=password)
        except Exception:
            print('xBloom 로그인 확인 실패. 계정 또는 서버 연결을 확인해 주세요.')
            return
        finally:
            del password, email
        report = register(cli, folder, recipes)
    deliver(report)
