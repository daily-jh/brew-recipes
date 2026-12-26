"""레시피 원장. 웹 표시값, 개별 JSON, ZIP, Colab 입력은 모두 여기서 생성한다."""

CENTER, CIRCLE, SPIRAL = 1, 2, 3
ON, OFF = 1, 2
COLAB_URL = "https://colab.research.google.com/drive/1xogYWfn1fF6bSJJwExMHJbukMTh4ZDvP"


def _pours(volumes, temps, flows, patterns, pauses, before=(), after=()):
    """before / after 는 진동을 켤 푸어 번호(1부터)."""
    columns = (volumes, temps, flows, patterns, pauses)
    if len({len(c) for c in columns}) != 1:
        raise ValueError("푸어 열 길이가 다릅니다")
    return [
        {
            "theName": "Bloom" if i == 1 else f"Pour{i - 1}",
            "volume": v, "temperature": t, "flowRate": f, "pattern": p, "pausing": s,
            "isEnableVibrationBefore": ON if i in before else OFF,
            "isEnableVibrationAfter": ON if i in after else OFF,
        }
        for i, (v, t, f, p, s) in enumerate(zip(*columns), 1)
    ]


def _config(name, dose, ratio, grind, rpm, pours):
    return {
        "theName": name, "dose": dose, "grandWater": ratio, "grinderSize": grind, "rpm": rpm,
        "cupType": 2, "adaptedModel": 1, "isEnableBypassWater": 2, "bypassVolume": 0,
        "isSetGrinderSize": 1, "pourList": pours,
    }


# theName 은 계정에서 기존 항목을 찾는 열쇠다. 이미 등록된 이름이므로 바꾸지 않는다.
RECIPES = [
    {
        "slug": "via-hot", "tone": "roast", "title": "VIA HOT Sweet", "tag": "HOT", "water": 240, "notes": [],
        "config": _config("VIA HOT · Sweet", 16, 15, 58, 80, _pours(
            [40, 100, 100], [93] * 3, [3.5] * 3, [SPIRAL, SPIRAL, CIRCLE], [35, 30, 0], before=[1])),
    },
    {
        "slug": "via-ice", "tone": "cold", "title": "VIA ICE Sweet", "tag": "ICE", "water": 160, "ice": 80,
        "notes": ["서버에 얼음 80g을 미리 담아 주세요. 얼음은 추출수 160ml에 포함되지 않아요."],
        "config": _config("VIA ICE · Sweet", 16, 10, 58, 80, _pours(
            [40] * 4, [93] * 4, [3.5] * 4, [SPIRAL, SPIRAL, SPIRAL, CIRCLE], [35, 30, 25, 0], before=[1])),
    },
    {
        "slug": "5876", "tone": "cherry", "title": "김승백 5876", "tag": "259ml 조정안", "water": 259,
        "notes": ["2차 스월링은 푸어 후 진동으로 옮겼어요. 진동 시간까지 같지는 않을 수 있어요."],
        "config": _config("김승백 · 5876 (259ml)", 14, 18.5, 65, 120, _pours(
            [50, 80, 70, 59], [94] * 4, [3, 3.5, 3.5, 3], [SPIRAL] * 4, [18, 12, 15, 0], after=[2])),
        "original": {
            "water": 260,
            "reason": "원본은 14g에 260ml라 비율이 18.5714…로 나누어떨어지지 않아요. "
                      "마지막 푸어를 60ml에서 59ml로 줄여 비율을 18.5로 맞췄어요.",
            "config": _config("김승백 · 5876", 14, 260 / 14, 65, 120, _pours(
                [50, 80, 70, 60], [94] * 4, [3, 3.5, 3.5, 3], [SPIRAL] * 4, [18, 12, 15, 0], after=[2])),
        },
    },
    {
        "slug": "round-one", "tone": "caramel", "title": "김승백 타도, 김동민 세팅", "tag": "라운드 1", "water": 225, "notes": [],
        "config": _config("김승백 타도 · 김동민 세팅", 15, 15, 65, 120, _pours(
            [60, 60, 60, 45], [92, 91, 90, 89], [3.5, 3.5, 3.5, 3],
            [SPIRAL, SPIRAL, SPIRAL, CENTER], [18, 18, 18, 0])),
    },
    {
        "slug": "4446", "tone": "leaf", "title": "김동민 4446", "tag": "기본형", "water": 180,
        "notes": ["변형: 첫 Pause를 45~50초로 늘리고, 추출 후 온수 30ml를 더해요. 등록되는 값은 기본형이에요."],
        "config": _config("김동민 · 4446", 12, 15, 66, 120, _pours(
            [40, 40, 40, 60], [92] * 4, [3] * 4, [SPIRAL, SPIRAL, SPIRAL, CENTER], [22, 22, 22, 0])),
    },
    {
        "slug": "round-two", "tone": "berry", "title": "동민님 레시피, 김승백 세팅", "tag": "라운드 2", "water": 180,
        "notes": ["변형: 라이트 로스팅이나 게이샤는 분쇄도 67로 맞춰요. 등록되는 값은 66이에요."],
        "config": _config("동민님 레시피 · 김승백 세팅", 12, 15, 66, 120, _pours(
            [40, 40, 40, 60], [92] * 4, [3.5] * 4, [SPIRAL, SPIRAL, SPIRAL, CENTER], [23, 23, 23, 0])),
    },
]
