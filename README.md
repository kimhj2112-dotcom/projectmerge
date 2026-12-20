# 🚀 Project Merge — Company Agent Universe × whatareaidoing

두 프로젝트를 하나로 합친 사이트입니다.

| 원래 프로젝트 | 합친 뒤 역할 |
|---|---|
| **companyagent** (3D 우주: 행성 = 프로젝트, 우주선 = AI 에이전트) | **첫 화면** `/` — 프로젝트 · 에이전트 역할 · 접속 주소를 보여 주고, 핸드오프 프롬프트를 작성 |
| **whatareaidoing** (볼트 노트 → 진행 대시보드, Claude로 이어가기) | **작업실** `/workspace/` — 넘겨받은 프롬프트로 Claude · 제미나이 · ChatGPT에서 작업을 이어감 |

원본 폴더(`C:\Users\T470\companyagent`, `C:\Users\T470\whatareaidoing`)는 건드리지 않았습니다.

## 실행
**`start.cmd` 더블클릭**이 가장 쉽습니다(창을 닫으면 서버가 꺼짐). 터미널에서는 이 폴더로 이동한 뒤:
```bash
python server.py              # → http://localhost:8800 (브라우저가 자동으로 열림)
python server.py 8800 --lan   # 폰에서도 보기 (외부 기기는 보기 전용)
```
파이썬 3 표준 라이브러리만 사용합니다. 볼트 위치는 `build_data.py`의 `VAULT` 줄, 또는 환경변수 `VAULT`.

## 흐름
1. **우주(첫 화면)** — 볼트 `1. Project/` 폴더 하나 = 행성 하나. 할 일 완료율이 높을수록 행성이 크고 본부에 가깝습니다.
2. 행성 클릭 → 상세 패널의 **🧭 작업 이어가기**
   - 이번 작업에 참여할 우주선 고르기(★ 리드 표시), "이번에 하고 싶은 것" 적기, 프롬프트 미리보기
   - **🚀 프롬프트 넘기고 작업실로 워프** → 하이퍼점프 모션 → `/workspace/?handoff=<id>`
3. **작업실** — 핸드오프 패널(우주선별 단계 타임라인 + 프롬프트)
   - 🛸 **Paseo의 Claude로 보내기** · 📋 복사 · 🎨 제미나이로 · 📝 ChatGPT로 · ✏️ 고치기(고친 내용 그대로 보냄)
   - 단계를 누르면 완료 표시(브라우저에 저장). 아래 대시보드 카드를 눌러도 그 프로젝트 프롬프트가 새로 만들어집니다.

## Paseo로 프롬프트 보내기
Claude 앱을 따로 열지 않고, 서버가 `paseo` CLI로 Paseo 안의 Claude 에이전트에 프롬프트를 전달합니다. 대화는 Paseo 앱(PC · 폰)에서 이어 갑니다.
- 그 프로젝트로 이 사이트가 연 대화가 **없으면** 볼트 폴더에서 새 Claude 대화를 엽니다 — 제목 `🪐 행성 · 프로젝트`, 라벨 `source=projectmerge`, `project=<행성id>`, 모드 `default`(파일 수정 · 명령 실행 전에 Paseo에서 허락을 받음)
- 대화가 **있으면** 같은 대화에 이어 보냅니다.
- 그 대화가 **작업 중이면 보내지 않습니다.** Paseo는 사람이 보낸 메시지를 대기열에 넣지 못하고 진행 중인 작업을 끊어 버리기 때문입니다. 끝난 뒤 다시 누르세요(보낸 직후 30초 동안도 같은 이유로 막힘).
- 작업 폴더는 기본이 볼트입니다. `projectmerge`(아크투루스)만 코드 폴더 `C:\Users\T470\projectmerge`에서 엽니다. 다른 프로젝트도 코드 폴더로 하려면 `data/planets.json`의 그 프로젝트에 `"paseoCwd": "C:\Users\T470\stock"`처럼 넣습니다.
- 서버를 고친 뒤에는 켜 둔 `python server.py`를 껐다 다시 켜야 반영됩니다.

## 함대 역할 분담 (`data/agents.json`)
| 우주선 | AI | 역할 |
|---|---|---|
| 🛸 커맨더호 | Claude | 기획 · 계획 · **프롬프트 작성** · 이미지 2안 **최종 판단** |
| 🎨 아틀리에호 | Gemini (ego 브라우저) | 이미지 · 영상 **후보 A** |
| 📝 스크라이브호 | ChatGPT (ego 브라우저) | 이미지 **후보 B** · 문서 · 카피 |
| 🔭 스카우트호 | Gemini 검색 | 자료수집 · 레퍼런스 |
| 📦 카고호 | Claude Code | HTML · CSS · JS · Python 코딩 · **모션그래픽** · 통합 |

이미지 · 영상 규칙: 같은 프롬프트를 제미나이와 ChatGPT에 보내 2안 → 커맨더호가 ① 의도 부합 ② 디테일 ③ 워터마크 · 글자 깨짐 ④ 비율 · 조명으로 골라 이유를 `data/art_review.json`에 남깁니다. 기록은 🎨 이미지 작업실(`/prompts.html`) 위쪽에 보입니다.

## 모션그래픽 (`js/motion.js`, 두 화면 공용)
- 인트로: `PROJECT MERGE` 글자 등장 + 먼 우주에서 본부로 날아 들어오는 카메라
- 하이퍼점프(우주 → 작업실) / 도착 빛줄기(작업실 진입)
- 작업실: 별 흐름 배경, 카드 순차 등장, 진행 막대 채움, 패널 스캔 빛, 프롬프트 타이핑
- 모두 `prefers-reduced-motion` 설정을 따릅니다.

## 파일
```
server.py          통합 서버 + API (/api/state · /api/vault · /api/prompt · /api/handoff · /api/log)
prompt_builder.py  핸드오프 프롬프트 생성 (상태 · 연결 현황 · 역할 · 단계 · 규칙)
build_data.py      볼트 노트 → data/vault.json (whatareaidoing)
index.html css/ js/main.js js/ships.js   3D 우주 (companyagent)
js/motion.js       공용 모션그래픽
workspace/         작업실 (whatareaidoing 화면 + merge.css 우주 테마 + 핸드오프 패널)
prompts.html       이미지 작업실 + 2안 심사 기록
data/planets.json  볼트 프로젝트 → 행성 매핑 (처음 보는 프로젝트는 자동으로 행성 생성)
data/agents.json   함대 역할 · 맡은 일 · 도구
data/art_review.json  이미지 2안 심사 기록
assets/planets/    행성 이미지   assets/art-review/  심사 후보 원본
tools/             companyagent 에이전트 스크립트 (API 키 방식, 선택)
```
`data/vault.json`, `data/handoffs.json`, `data/projects.json`은 실행 중 자동 생성되는 개인 데이터라 `.gitignore`에 들어 있습니다.
