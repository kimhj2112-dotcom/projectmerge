"""Project Merge — Company Agent Universe × whatareaidoing 통합 서버 (표준 라이브러리만 사용)

    python server.py              # http://localhost:8800 (이 PC 전용)
    python server.py 8800 --lan   # 폰 등 다른 기기에서도 접속 (외부 기기는 보기 전용)

화면
  /             첫 화면 — 3D 우주 (행성 = 볼트 프로젝트, 우주선 = AI 에이전트)
  /workspace/   whatareaidoing 작업실 — 핸드오프 받은 프롬프트로 작업 이어가기
  /prompts.html 행성 이미지 작업실 (Gemini · ChatGPT 2안 → 선택)

API
  GET  /api/state                 행성(볼트 프로젝트) · 우주선 · 미션로그 · 연결 현황
  GET  /api/vault                 whatareaidoing 대시보드용 볼트 데이터
  GET  /api/prompt?project=&agents=&intent=   핸드오프 프롬프트 미리보기
  POST /api/handoff               {"project","agents":[...],"intent"} → {"id"} 핸드오프 저장
  GET  /api/handoff/<id>          저장된 핸드오프
  POST /api/paseo                 {"handoff","prompt"?} → Paseo의 Claude 에이전트로 프롬프트 전달
  POST /api/log                   {"agent","text"} 미션로그 추가
  POST /api/planet-image/<id>     행성 이미지 업로드
"""
import datetime
import hashlib
import ipaddress
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except AttributeError:
    pass

import build_data
import prompt_builder

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
PLANET_DIR = ROOT / "assets" / "planets"
IMAGE_EXT = {".png", ".jpg", ".jpeg", ".webp"}
MAGIC = {b"\x89PNG\r\n\x1a\n": ".png", b"\xff\xd8\xff": ".jpg", b"RIFF": ".webp"}
MAX_UPLOAD = 20 * 1024 * 1024
LOCK = threading.Lock()
VAULT_TTL = 60  # 초 — 이보다 오래된 볼트 데이터는 뒤에서 다시 읽는다 (구글드라이브는 한 번 읽는 데 1분 넘게 걸리기도 함)
_vault_cache = {"t": 0, "data": None}
_vault_refreshing = threading.Lock()   # 뒤에서 다시 읽는 작업은 한 번에 하나만
_vault_first = threading.Lock()


def now():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M")


def read_json(name, default):
    try:
        return json.loads((DATA / name).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def write_json(name, obj):
    (DATA / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")


def append_log(agent, text):
    with LOCK:
        log = read_json("mission_log.json", [])
        entry = {"time": now(), "agent": str(agent)[:40], "text": str(text)[:300]}
        log.append(entry)
        write_json("mission_log.json", log[-500:])
    return entry


def network_addresses():
    """PC의 IPv4 주소를 Wi-Fi(사설망)와 Tailscale(100.64.0.0/10)로 분류"""
    try:
        ips = {i[4][0] for i in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)}
    except OSError:
        ips = set()
    ts_net = ipaddress.ip_network("100.64.0.0/10")
    out = {"wifi": [], "tailscale": []}
    for ip in sorted(ips):
        addr = ipaddress.ip_address(ip)
        if addr.is_loopback or addr.is_link_local:
            continue
        out["tailscale" if addr in ts_net else "wifi"].append(ip)
    return out


# ---------------- 볼트(whatareaidoing) → 행성(companyagent) ----------------
def _read_vault():
    """볼트를 실제로 읽는다 (구글드라이브가 느리면 1분 넘게 걸릴 수 있다)."""
    try:
        return build_data.build()
    except SystemExit as e:  # 볼트를 못 찾음
        data = read_json("vault.json", None) or {
            "updated": now(), "vault": str(build_data.VAULT), "projects": [], "assistants": [], "connections": []}
        return {**data, "warning": str(e)}


def _refresh_vault():
    try:
        data = _read_vault()
        _vault_cache.update(t=time.time(), data=data)
    except Exception as e:  # 드라이브 오류 — 이전 데이터를 그대로 쓴다
        print(f"볼트 다시 읽기 실패: {e}")
    finally:
        _vault_refreshing.release()


def vault_data():
    """볼트 데이터. 구글드라이브가 느려도 화면이 멈추지 않게
    마지막으로 읽은 것(메모리 → data/vault.json)을 바로 돌려주고, 오래됐으면 뒤에서 다시 읽는다."""
    if _vault_cache["data"] is None:
        saved = read_json("vault.json", None)
        if saved:
            _vault_cache.update(t=0, data=saved)  # 디스크 사본 — 곧 뒤에서 새로 읽는다
    if _vault_cache["data"] is None:  # 처음 한 번은 어쩔 수 없이 기다린다
        with _vault_first:
            if _vault_cache["data"] is None:
                _vault_cache.update(t=time.time(), data=_read_vault())
        return _vault_cache["data"]
    if time.time() - _vault_cache["t"] >= VAULT_TTL and _vault_refreshing.acquire(blocking=False):
        threading.Thread(target=_refresh_vault, daemon=True).start()
    return _vault_cache["data"]


def status_label(pct, total):
    if not total:
        return "착수"
    if pct >= 100:
        return "완료"
    if pct >= 80:
        return "마무리"
    return "진행중" if pct >= 20 else "착수"


def planets_from_vault(vault):
    cfg = read_json("planets.json", {})
    mapping, auto = cfg.get("projects", {}), cfg.get("auto", [{"texture": "ocean", "color": "#0ea5e9"}])
    images = {}
    for p in sorted(PLANET_DIR.glob("*.*"), key=lambda f: f.stat().st_mtime):
        if p.suffix.lower() in IMAGE_EXT:  # 최신 파일 우선, ?v= 로 캐시 무효화
            images[p.stem] = f"assets/planets/{p.name}?v={int(p.stat().st_mtime)}"
    notes = {p["id"]: p for p in read_json("planet_prompts.json", {}).get("planets", [])}
    out = []
    for vp in vault.get("projects", []):
        name = vp["name"]
        m = mapping.get(name)
        if not m:  # 처음 보는 프로젝트 → 이름으로 모양 · 색을 정해 새 행성
            h = int(hashlib.md5(name.encode("utf-8")).hexdigest(), 16)
            m = {**auto[h % len(auto)], "id": f"p{h % 10**8}", "planet": f"신규 {name[:6]}", "lead": "commander", "media": ""}
        pct = round(vp["done"] * 100 / vp["total"]) if vp["total"] else 0
        pid = m["id"]
        out.append({
            "id": pid, "planet": m["planet"], "project": name, "texture": m.get("texture", "ocean"),
            "rings": m.get("rings", False), "color": m.get("color", "#7dd3fc"), "theme": m.get("theme", ""),
            "lead": m.get("lead", "commander"), "media": m.get("media", ""), "localUrl": vp["pcUrl"] if "pcUrl" in vp else m.get("localUrl"),
            "progress": pct, "status": status_label(pct, vp["total"]), "desc": vp.get("goal", ""),
            "done": vp["done"], "total": vp["total"], "next": vp.get("next", ""), "due": vp.get("due", ""),
            "dueIsSuggestion": vp.get("dueIsSuggestion", False), "lastEdited": vp.get("lastEdited", ""),
            "path": vp.get("path", ""), "image": images.get(pid), "phoneUrl": vp["phoneUrl"] if "phoneUrl" in vp else m.get("phoneUrl"),
            "noWeb": vp.get("pcUrl") == "" and not vp.get("phoneUrl"), "webNote": vp.get("webNote", ""),
            "design_note": notes.get(pid, {}).get("design_note_ko"),
        })
    # tools/*.py(행성 이미지 · 문구 도구)가 읽는 스냅샷
    write_json("projects.json", [{k: p[k] for k in ("id", "planet", "project", "theme", "texture", "color", "progress", "status", "desc")} for p in out])
    return out


def state():
    vault = vault_data()
    return {
        "projects": planets_from_vault(vault),
        "agents": read_json("agents.json", []),
        "log": read_json("mission_log.json", [])[-50:],
        "assistants": vault.get("assistants", []),
        "connections": vault.get("connections", []),
        "vault": vault.get("vault", ""),
        "warning": vault.get("warning"),
        "updated": vault.get("updated"),
    }


def make_prompt(project_name, agent_ids=None, intent=""):
    st = state()
    proj = next((p for p in st["projects"] if p["project"] == project_name or p["id"] == project_name), None)
    if not proj:
        return None, None
    agents = st["agents"]
    if agent_ids:
        agents = [a for a in agents if a["id"] in agent_ids]
    res = prompt_builder.build_prompt(proj, agents, st["assistants"], st["connections"], st["vault"], intent)
    return proj, res


# ---------------- Paseo: 프롬프트를 Paseo 안의 Claude 에이전트로 ----------------
PASEO_SOURCE = "source=projectmerge"   # 이 사이트가 만든 에이전트 표시
PASEO_GRACE = 30                        # 초 — 보낸 직후 Paseo 상태가 '작업 중'으로 바뀌기 전의 틈
_last_sent = {}                         # 에이전트 id → 마지막으로 보낸 시각
PASEO_LOCK = threading.Lock()


class BusyError(RuntimeError):
    """보낼 대화가 아직 작업 중"""


def find_paseo():
    """paseo CLI 명령. 윈도우의 paseo.cmd는 줄바꿈 · 한글 인자를 망가뜨려서 node로 스크립트를 직접 부른다."""
    node = shutil.which("node")
    script = Path(os.environ.get("APPDATA", "")) / "npm" / "node_modules" / "@getpaseo" / "cli" / "bin" / "paseo"
    if node and script.exists():
        return [node, "--disable-warning=DEP0040", str(script)]
    exe = shutil.which("paseo")
    return [exe] if exe else None


def paseo(args, timeout=60):
    base = find_paseo()
    if not base:
        raise RuntimeError("Paseo CLI가 없어요 (npm install -g @getpaseo/cli)")
    # 서버가 Paseo 에이전트 터미널 안에서 켜졌어도 그 에이전트의 하위 작업으로 붙지 않게 표시 변수를 뺀다
    env = {k: v for k, v in os.environ.items() if k not in ("PASEO_AGENT_ID", "PASEO_WORKSPACE_ID", "PASEO_AGENT_CWD")}
    r = subprocess.run(base + args + ["--json"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env=env, timeout=timeout, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip()[-300:] or "paseo 실행 실패")
    try:
        return json.loads(r.stdout)
    except ValueError:
        return {}


def send_to_paseo(h, prompt):
    """핸드오프 프롬프트를 Paseo의 Claude 에이전트로 보낸다.
    같은 프로젝트로 이 사이트가 연 대화가 있으면 그 대화에 이어 보내고(작업 중이면 끊지 않고 거절), 없으면 새로 연다."""
    cfg = read_json("planets.json", {}).get("projects", {}).get(h["project"], {})
    cwd = cfg.get("paseoCwd") or str(build_data.VAULT)
    label = f"project={h['planetId']}"
    title = f"🪐 {h['planet']} · {h['project']}"
    agents = paseo(["ls", "-g", "--label", PASEO_SOURCE, "--label", label])
    agents = agents if isinstance(agents, list) else []
    if agents:
        a = agents[0]
        # 사람이 보낸 메시지는 Paseo가 대기열에 못 넣고 진행 중인 작업을 끊는다 → 작업 중이면 보내지 않는다
        if a.get("status") == "running" or time.time() - _last_sent.get(a["id"], 0) < PASEO_GRACE:
            raise BusyError(f"Paseo의 「{a.get('name') or title}」가 아직 작업 중이에요 — 끝난 뒤 다시 보내 주세요 (프롬프트는 📋 복사로 직접 붙여 넣어도 돼요)")
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".md", delete=False) as f:
            f.write(prompt)
        try:
            paseo(["send", a["id"], "--prompt-file", f.name, "--no-wait"], timeout=120)
            _last_sent[a["id"]] = time.time()
        finally:
            os.unlink(f.name)
        return a["id"], f"Paseo의 기존 대화 「{a.get('name') or title}」에 프롬프트를 이어 보냈어요"
    res = paseo(["run", "--no-wait", "--provider", "claude", "--mode", "default", "--title", title,
                 "--label", PASEO_SOURCE, "--label", label, "--cwd", cwd, prompt], timeout=120)
    aid = (res.get("id") or res.get("agentId")) if isinstance(res, dict) else None
    if aid:
        _last_sent[aid] = time.time()
    return aid, f"Paseo에 Claude 대화 「{title}」를 열고 프롬프트를 보냈어요"


# ---------------- HTTP ----------------
class Handler(SimpleHTTPRequestHandler):
    port = 8800
    lan = False

    def _send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        path = url.path
        if path == "/api/state":
            st = state()
            st["network"] = {"port": self.port, "lan": self.lan, **network_addresses()}
            return self._send_json(st)
        if path == "/api/vault":
            return self._send_json(vault_data())
        if path == "/api/prompts":
            return self._send_json(read_json("planet_prompts.json", {}))
        if path == "/api/art-review":
            return self._send_json(read_json("art_review.json", []))
        if path == "/api/prompt":
            ids = [x for x in q.get("agents", "").split(",") if x] or None
            proj, res = make_prompt(q.get("project", ""), ids, q.get("intent", "")[:1000])
            if not proj:
                return self._send_json({"error": "그런 프로젝트가 없어요"}, 404)
            return self._send_json({"project": proj, **res})
        if path.startswith("/api/handoff/"):
            hid = path.rsplit("/", 1)[-1]
            h = next((x for x in read_json("handoffs.json", []) if x["id"] == hid), None)
            return self._send_json(h or {"error": "핸드오프를 찾을 수 없어요"}, 200 if h else 404)
        if path.startswith(("/data/", "/tools/", "/.git", "/__pycache__")) or path.endswith(".py"):
            return self.send_error(404)
        return super().do_GET()

    def _read_body(self, limit=100_000):
        length = int(self.headers.get("Content-Length", 0))
        return self.rfile.read(min(length, limit)) if length > 0 else b""

    def _upload_planet(self, pid):
        """Gemini · ChatGPT 에서 받은 행성 이미지 업로드 → assets/planets/<id>.<ext>"""
        planets = {p["id"]: p for p in state()["projects"]}
        if pid not in planets:
            return self._send_json({"error": "알 수 없는 행성 id"}, 404)
        length = int(self.headers.get("Content-Length", 0))
        if not 0 < length <= MAX_UPLOAD:
            return self._send_json({"error": "이미지는 20MB 이하만 가능"}, 413)
        data = self.rfile.read(length)
        ext = next((e for magic, e in MAGIC.items() if data.startswith(magic)), None)
        if ext == ".webp" and data[8:12] != b"WEBP":
            ext = None
        if not ext:
            return self._send_json({"error": "PNG / JPG / WEBP 이미지만 가능"}, 415)
        PLANET_DIR.mkdir(parents=True, exist_ok=True)
        for old in PLANET_DIR.glob(f"{pid}.*"):
            old.unlink()
        (PLANET_DIR / f"{pid}{ext}").write_bytes(data)
        append_log("atelier", f"{planets[pid]['planet']} 행성 이미지 적용")
        return self._send_json({"ok": True, "file": f"{pid}{ext}"}, 201)

    def do_POST(self):
        # 쓰기는 이 PC에서만 — 폰 등 외부 기기는 보기 전용
        if self.client_address[0] not in ("127.0.0.1", "::1"):
            return self._send_json({"error": "외부 기기에서는 보기만 가능합니다"}, 403)
        # 다른 웹사이트가 몰래 부르지 못하게 이 사이트만 붙이는 헤더를 확인
        if self.headers.get("X-Merge") != "1":
            return self._send_json({"error": "허용되지 않은 요청이에요"}, 403)
        path = urlparse(self.path).path
        if path.startswith("/api/planet-image/"):
            return self._upload_planet(path.rsplit("/", 1)[-1])
        try:
            payload = json.loads(self._read_body() or b"{}")
        except ValueError:
            return self._send_json({"error": "JSON 형식이 아니에요"}, 400)
        if path == "/api/log":
            if not payload.get("agent") or not payload.get("text"):
                return self._send_json({"error": "agent, text 필요"}, 400)
            return self._send_json(append_log(payload["agent"], payload["text"]), 201)
        if path == "/api/paseo":
            h = next((x for x in read_json("handoffs.json", []) if x["id"] == str(payload.get("handoff", ""))), None)
            if not h:
                return self._send_json({"error": "핸드오프를 찾을 수 없어요"}, 404)
            prompt = str(payload.get("prompt") or h["prompt"])[:20000]
            try:
                with PASEO_LOCK:  # 동시에 두 번 눌러도 차례로 — 두 번째는 '작업 중'으로 거절된다
                    aid, msg = send_to_paseo(h, prompt)
            except BusyError as e:
                return self._send_json({"error": str(e)}, 409)
            except Exception as e:  # Paseo가 꺼져 있거나 CLI가 없을 때
                return self._send_json({"error": f"Paseo로 보내지 못했어요: {e}"}, 502)
            append_log("commander", f"「{h['project']}」 핸드오프 프롬프트 → Paseo의 Claude로 전달")
            return self._send_json({"ok": True, "agentId": aid, "message": msg})
        if path == "/api/handoff":
            ids = [str(x) for x in payload.get("agents", []) if x] or None
            intent = str(payload.get("intent", ""))[:1000]
            proj, res = make_prompt(str(payload.get("project", "")), ids, intent)
            if not proj:
                return self._send_json({"error": "그런 프로젝트가 없어요"}, 404)
            rec = {"id": uuid.uuid4().hex[:10], "time": now(), "project": proj["project"], "planet": proj["planet"],
                   "planetId": proj["id"], "color": proj["color"], "agents": ids, "intent": intent, **res}
            with LOCK:
                hs = read_json("handoffs.json", [])
                hs.append(rec)
                write_json("handoffs.json", hs[-100:])
            append_log("commander", f"「{proj['project']}」 핸드오프 프롬프트 작성 → whatareaidoing 작업실로 전달")
            return self._send_json({"id": rec["id"]}, 201)
        return self.send_error(404)

    def log_message(self, fmt, *args):
        pass  # 콘솔을 조용하게


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8800
    host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
    Handler.port, Handler.lan = port, host == "0.0.0.0"
    # 윈도우에서 reuse를 켜면 같은 포트에 서버 두 개가 붙어 옛 서버가 요청을 받을 수 있다 → 끈다
    ThreadingHTTPServer.allow_reuse_address = os.name != "nt"
    try:
        server = ThreadingHTTPServer((host, port), partial(Handler, directory=str(ROOT)))
    except OSError:
        print(f"이미 켜져 있어요 → http://localhost:{port}")
        webbrowser.open(f"http://localhost:{port}")
        return
    print(f"🚀 Project Merge → http://localhost:{port}   (작업실: /workspace/ · 끄려면 Ctrl+C)")
    if host == "0.0.0.0":
        net = network_addresses()
        for kind, ips in (("Wi-Fi", net["wifi"]), ("Tailscale", net["tailscale"])):
            for ip in ips:
                print(f"📱 {kind} → http://{ip}:{port}")
    if not find_paseo():
        print("※ Paseo CLI가 없어요. 작업실의 'Paseo로 보내기'가 동작하지 않아요.")
    if "--no-open" not in sys.argv:
        threading.Timer(0.8, lambda: webbrowser.open(f"http://localhost:{port}")).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버 종료")


if __name__ == "__main__":
    main()
