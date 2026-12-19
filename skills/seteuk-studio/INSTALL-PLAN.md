# 전역 설치 계획(실행 전 안내)

이 문서는 계획만 적는다. 설치는 공격대장의 신호를 받은 뒤 실행한다. 삭제·덮어쓰기는 하지 않고, 같은 이름이 이미 있으면 멈추고 보고한다.

## 전제

1. 제미나이(generated 재생성)·코덱스(이 스킬) 패치를 본체 레포 `~/Workspace/00_projects-and-labs/seteuk-studio` main에 적용하고 로컬 커밋만 한다(푸시는 소유자에게 따로 묻는다). 클로드대장이 배포 중이면 끝날 때까지 기다린다.
2. 본체에서 `npm install`이 되어 있어야 한다(실행기가 레포의 `node_modules/vite`와 `src/`를 쓴다).

## 링크 대상(기존 스킬과 같은 방식: 레포 안 스킬 폴더를 심볼릭 링크)

`<레포>` = 이 컴퓨터에 받아 둔 seteuk-studio 레포 폴더의 절대 경로(설치할 때 그 컴퓨터에서 확인해 넣음)

| 도구 | 링크 | 2026-12-19 확인(ls만) |
|---|---|---|
| Claude Code | `~/.claude/skills/seteuk-studio` → `<레포>/skills/seteuk-studio` | 없음(충돌 없음). Orca 프로필 홈의 `skills`도 `~/.claude/skills`를 가리키므로 함께 보임 |
| Codex | `~/.codex/skills/seteuk-studio` → 같은 폴더 | 없음(충돌 없음) |
| Antigravity(Gemini) | `~/.gemini/config/skills/seteuk-studio` → 같은 폴더 | 없음(충돌 없음). 이 폴더에 `activity-design`이 같은 방식으로 링크되어 있어 Gemini 쪽 스킬 폴더로 판단 |
| (선택) Antigravity CLI | `~/.gemini/antigravity-cli/skills/seteuk-studio` | 없음. 지금은 `ego-browser` 하나만 있어 쓰임이 불분명하므로 소유자에게 물은 뒤에만 |

`~/dotfiles/ai-config/antigravity`에는 `AGENTS.md` 링크와 상태 표시줄 파일만 있고 스킬 폴더는 없다.

## 실행 순서(신호 뒤)

```sh
R=<레포>/skills/seteuk-studio
for L in ~/.claude/skills ~/.codex/skills ~/.gemini/config/skills; do
  [ -e "$L/seteuk-studio" ] || [ -L "$L/seteuk-studio" ] && { echo "이미 있음: $L/seteuk-studio"; exit 1; }
done
ln -s "$R" ~/.claude/skills/seteuk-studio
ln -s "$R" ~/.codex/skills/seteuk-studio
ln -s "$R" ~/.gemini/config/skills/seteuk-studio
```

## 설치 뒤 확인

1. 링크가 가리키는 곳: `readlink` 세 곳, `ls <링크>/SKILL.md`.
2. 목록에 보이는지: Claude Code 새 세션의 스킬 목록에 `seteuk-studio`, Codex는 `~/.codex/skills` 폴더 읽기(또는 새 세션의 스킬 목록).
3. 설치 경로로 합성 시험: 레포에서 `npx vitest run tests/skill`(실행기 단위 시험), 그리고 `node ~/.claude/skills/seteuk-studio/scripts/run.mjs --agent answers ...`를 합성 설문으로 한 번 돌려 `need-answers`가 나오고 요청 파일에 이름·학번이 0건인지 확인.
4. 되돌리기: 링크 세 개만 휴지통으로(원본 폴더는 건드리지 않음).
