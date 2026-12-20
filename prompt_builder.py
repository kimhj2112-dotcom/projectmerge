"""핸드오프 프롬프트 만들기 — Company Agent Universe(커맨더호) → whatareaidoing 작업실

행성(프로젝트) 하나의 상태 · 연결 현황 · 함대(에이전트) 역할을 엮어
"작업을 이어가기 위한 정교한 프롬프트"와 단계별 계획을 만든다.
파이썬 표준 라이브러리만 쓴다.
"""

from datetime import date

STATUS_ICON = {"✅": "✅", "⚠️": "⚠️", "⚠": "⚠️", "❌": "❌", "⏸": "⏸", "⏸️": "⏸"}

# 이미지 · 영상 작업 규칙 — Gemini(아틀리에호)와 ChatGPT(스크라이브호)가 같은 프롬프트로 만들고 커맨더호가 고른다
MEDIA_RULE = (
    "이미지·영상은 ego 브라우저로 제미나이(gemini.google.com)와 ChatGPT(chatgpt.com)에 "
    "똑같은 프롬프트를 보내 2안을 만든다. 커맨더호가 ① 의도 부합 ② 디테일·품질 ③ 워터마크·글자 깨짐 ④ 비율·배경 "
    "네 가지로 비교해 하나를 고르고, 고른 이유를 1줄로 남긴다."
)


def dday(due):
    if not due:
        return "날짜 미정"
    try:
        y, m, d = map(int, due.split("-"))
        diff = (date(y, m, d) - date.today()).days
    except ValueError:
        return "날짜 미정"
    if diff == 0:
        return "D-Day"
    return f"D-{diff}" if diff > 0 else f"D+{-diff} (지남)"


def related(rows, name, key):
    """볼트 표에서 이 프로젝트를 쓰는 줄만 ('전체' 포함)."""
    out = []
    for r in rows:
        used = r.get(key, "")
        if used.strip() == "전체" or name in [u.strip() for u in used.split(",")]:
            out.append(r)
    return out


def plan_steps(project, agents, media):
    """우주선별 이번 작업 단계. agents: 포함할 우주선 목록(순서 유지)."""
    ids = {a["id"] for a in agents}
    steps = []

    def add(aid, text):
        if aid in ids:
            a = next(x for x in agents if x["id"] == aid)
            steps.append({"agent": aid, "ship": a["name"], "ai": a["ai"], "text": text})

    nxt = project.get("next") or "할 일 노트에서 다음 일을 정하기"
    add("commander", f"_카드.md · 할 일.md · 최근 진행 기록을 읽고 지금 상태를 3줄로 정리, 「{nxt}」를 포함한 다음 3단계 계획 제안")
    add("scout", "계획에 필요한 레퍼런스 · 공식 문서를 찾아 출처와 함께 5줄 이내로 요약")
    if media:
        add("atelier", f"{media} 후보 A — ego 브라우저로 제미나이에서 생성, 파일로 내려받기")
        add("scribe", f"{media} 후보 B — ego 브라우저로 ChatGPT에서 같은 프롬프트로 생성 + 필요한 설명 문구 작성")
        add("commander", "후보 A · B를 비교해 하나 선택, 이유 1줄 기록")
    else:
        add("scribe", "결과를 사람이 읽기 쉬운 문서 · 체크리스트로 정리")
    add("cargo", "HTML · CSS · JavaScript · Python 코드 반영 + 화면 전환 · 등장 모션그래픽 적용 → 실행해서 확인")
    add("commander", "끝나면 진행 기록 한 줄과 미션 로그(POST /api/log) 남기기")
    return steps


def build_prompt(project, agents, assistants=(), connections=(), vault="", intent="", media=None):
    """project: /api/state 의 행성 한 개. agents: 포함할 우주선(agents.json 항목)."""
    name = project["project"]
    media = project.get("media", "") if media is None else media
    folder = (project.get("path") or f"1. Project/{name}").replace("/", "\\")
    pct = project.get("progress", 0)
    due = project.get("due", "")
    due_txt = f"{due} · {dday(due)}{' (제안값)' if project.get('dueIsSuggestion') else ''}" if due else "날짜 미정"

    conns = related(connections, name, "usedBy")
    blocked = [c for c in conns if STATUS_ICON.get(c.get("status", ""), "") in ("⚠️", "❌")]
    helpers = [a for a in related(assistants, name, "projects")
               if a.get("name") not in ("Claude", "Claude Code", "제미나이", "ChatGPT")]
    steps = plan_steps(project, agents, media)

    L = []
    L.append(f"# 미션 핸드오프 — 「{name}」 ({project.get('planet', '')} 행성)")
    L.append(f"보낸 곳: Company Agent Universe · 커맨더호  →  받는 곳: whatareaidoing 작업실  ({date.today():%Y-%m-%d})")
    L.append("")
    L.append("너는 이 프로젝트를 이어서 진행하는 커맨더호(Claude)다. 아래 상태와 역할 분담을 기준으로 작업을 이어가자.")
    if intent.strip():
        L.append("")
        L.append(f"## 0. 이번에 하고 싶은 것\n{intent.strip()}")
    L.append("")
    L.append("## 1. 지금 상태")
    L.append(f"- 끝점(목표): {project.get('desc') or '(카드에 아직 없음)'}")
    L.append(f"- 진행: {project.get('done', 0)}/{project.get('total', 0)} ({pct}%) · 목표일 {due_txt}")
    L.append(f"- 다음 할 일: {project.get('next') or '(할 일 노트에 남은 일이 없음)'}")
    if project.get("lastEdited"):
        L.append(f"- 마지막 노트 수정: {project['lastEdited']}")
    L.append(f"- 폴더: {vault}\\{folder}" if vault else f"- 폴더: {folder}")
    L.append("- 먼저 볼트의 CLAUDE.md, 이 폴더의 _카드.md · 할 일.md · 가장 최근 진행 기록을 읽는다.")
    if project.get("localUrl"):
        L.append(f"- 접속 주소: {project['localUrl']}")
    L.append("")
    L.append("## 2. 연결 현황")
    if conns:
        for c in conns:
            memo = f" — {c['memo']}" if c.get("memo") else ""
            L.append(f"- {STATUS_ICON.get(c.get('status', ''), c.get('status', ''))} {c['name']}: {c.get('link', '')}{memo}")
        if blocked:
            L.append(f"- ⚠️ 막힌 연결 {len(blocked)}건({', '.join(c['name'] for c in blocked)})이 다음 할 일을 막는지 먼저 확인한다.")
    else:
        L.append("- (볼트 연결 현황 표에 이 프로젝트 줄이 없음)")
    L.append("")
    L.append("## 3. 역할 분담 (함대)")
    for a in agents:
        L.append(f"- {a['name']} · {a['ai']} — {a['role']}. {a.get('duty', '')} [{a.get('tool', '')}]")
    for h in helpers:
        L.append(f"- 보조 · {h['name']} ({h.get('where', '')}) — {h.get('role', '')}")
    L.append("")
    L.append("## 4. 이번 작업 순서")
    for i, s in enumerate(steps, 1):
        L.append(f"{i}. [{s['ship']} · {s['ai']}] {s['text']}")
    L.append("")
    L.append("## 5. 규칙")
    if media:
        L.append(f"- {MEDIA_RULE}")
    L.append("- 사이트 코드는 HTML · CSS · JavaScript · Python 으로 쓴다. 모션은 prefers-reduced-motion 을 지킨다.")
    L.append("- 노트는 내가 시키기 전에는 고치지 않는다. API 키 · 비밀번호는 노트나 코드에 적지 않는다.")
    L.append("- 답은 한국어로, 먼저 '지금 상태 3줄 + 다음 3단계'만 보여 주고 내 확인을 기다린다.")
    return {"prompt": "\n".join(L), "steps": steps, "blocked": [c["name"] for c in blocked], "media": media}
