# 세특 작업실 설치와 실행

이 문서는 저장소를 받아 고치거나 스킬로 연결하는 사람을 위한 것입니다. 바탕화면 아이콘으로 쓰려는 선생님은 [설치 안내](../../설치.md)를 따릅니다. 설치용 묶음은 `node scripts/pack.mjs`로 만듭니다.

## 준비

세특 작업실 저장소 전체를 컴퓨터에 둡니다. 스킬은 같은 저장소의 앱 코드와 설치된 패키지를 사용합니다. 아래 명령은 저장소 최상위 폴더에서 실행합니다.

- Node.js 22.12 이상과 npm을 준비합니다. 새로 받은 저장소에 의존 패키지가 없을 때만 `npm ci`를 실행합니다.
- 화면에서 사용할 명령줄 도구 중 하나 이상을 설치하고 본인의 구독 계정으로 로그인합니다. 로그인과 인증 정보 입력은 사용자가 직접 합니다. 이 스킬에 API 키를 입력하거나 설정하지 않습니다.
- `node scripts/export-skill-data.mjs --check`로 앱과 규칙 생성물이 일치하는지 확인합니다. 어긋나면 저장소 관리자에게 알립니다.

## 스킬 목록에 연결하기

이미 같은 저장소에 연결했다면 이 단계는 건너뜁니다. macOS에서 설치할 도구의 기존 스킬 폴더에만 심볼릭 링크를 만듭니다.

| 도구 | 링크 위치 |
|---|---|
| Claude Code | `~/.claude/skills/seteuk-studio` |
| Codex | `~/.codex/skills/seteuk-studio` |
| Antigravity | `~/.gemini/config/skills/seteuk-studio` |

아래 예시는 Codex용입니다. 다른 도구는 표에 맞춰 `parent`만 바꿉니다. 대상이 이미 있거나 끊어진 링크이면 기존 항목을 그대로 둡니다.

```sh
parent=~/.codex/skills
target="$parent/seteuk-studio"
source_dir="$(pwd -P)/skills/seteuk-studio"
if [ -d "$parent" ] && [ -f "$source_dir/run.mjs" ] && [ -f "$source_dir/SKILL.md" ] &&
   [ ! -e "$target" ] && [ ! -L "$target" ]; then
  ln -s "$source_dir" "$target"
fi
readlink "$target"
```

표시된 경로가 이 저장소의 `skills/seteuk-studio`인지 확인하고 새 대화에서 세특 작업실을 요청합니다. 링크 설치 없이도 저장소에서 바로 실행할 수 있습니다.

## 개인 구글 계정으로 쓰기: 안티그래비티

구글은 2026-06-18에 개인 구글 계정의 `gemini` 명령줄 로그인을 끝냈습니다. 개인 구독(무료 요금제 포함)으로 구글 모델을 쓰려면 로그인한 안티그래비티 명령줄(`agy`)을 선택합니다. `gemini` 연결은 학교·기업 라이선스가 있는 경우에만 안내합니다.

1. **설치** (공식 안내: https://antigravity.google/download , 문서 https://antigravity.google/docs/getting-started?tab=cli )
   - 윈도우(PowerShell): `irm https://antigravity.google/cli/install.ps1 | iex` — 설치 위치는 `C:\Users\<사용자>\AppData\Local\agy\bin` 입니다.
   - 맥: 터미널에서 `curl -fsSL https://antigravity.google/cli/install.sh | bash` — 설치 위치는 `~/.local/bin/agy` 입니다.
   - 설치한 뒤 새 터미널을 열고 `agy --version`이 나오는지 확인합니다.
2. **구글 계정 로그인**: 터미널에서 `agy`를 한 번 열고 안내에 따라 브라우저에서 「Continue with Google」로 본인 구글 계정에 로그인합니다. 비밀번호와 인증은 직접 입력하며 이 스킬에 따로 넣지 않습니다.
3. **작업실 켜기**: `node skills/seteuk-studio/run.mjs serve --backend 'antigravity' --port '4780'`. 서버를 켤 때 지어낸 문장으로 도구가 막히는지 한 번 시험하는데, 로그인이 안 되어 있으면 「안티그래비티를 한 번 열어 구글 계정으로 로그인해 주세요」라고 알려 줍니다.

알아 둘 점
- 18세 이상 본인 계정만 쓸 수 있습니다. 개인 구글 계정은 무료 요금제로도 됩니다. 학교(워크스페이스) 계정은 학교 관리자 설정이 따로 필요하니 먼저 확인하세요.
- 요청 하나마다 안내 글이 약 2만 토큰씩 더 붙어서, 다른 연결보다 사용량이 빨리 줄어듭니다.
- 안티그래비티는 요청마다 대화를 저장합니다. 작업실은 요청이 끝날 때마다 자기가 만든 대화만 지우지만, 안티그래비티의 대화 목록에는 제목 등의 요약이 남을 수 있습니다. 대화를 지우지 못하면 화면에 알려 드리니, 안티그래비티를 열어 방금 만들어진 대화를 직접 지워 주세요.

## 화면으로 진행

진행 순서: 과목 고르기 → 단원 고르기 → 문항 고치기 → 설문 만들기 → 응답 올리기 → 역량 순서 → 문장 고르기 → 말투 확인 → 작업 표 → 내보내기

```sh
node skills/seteuk-studio/run.mjs serve --backend 'auto' --port '4780'
```

- `auto`는 Claude Code, Codex, 안티그래비티, Gemini 순으로 로그인한 도구를 고릅니다. 특정 구독을 쓰려면 `claude`, `codex`, `antigravity`, `gemini` 중 하나를 지정합니다. 안티그래비티는 쓰기 전에 도구를 막는 장치가 작동하는지 확인하며(보통 AI 호출 1회, 최대 2회), 확인하지 못하면 쓰지 않고 이유를 알려 줍니다.
- 명령을 실행하면 앱을 빌드해 이 컴퓨터에서만 서버를 엽니다. 명부를 따로 넘기지 않습니다. 화면에서 설문을 올리면 연결부가 이름과 학번을 메모리에만 보관해 전송 직전에 대조합니다.
- 터미널에 표시된 `http://127.0.0.1` 주소를 같은 컴퓨터에서 엽니다. 기본 포트 4780이 사용 중이면 `--port '0'`으로 빈 포트를 배정받습니다. 브라우저 자동 저장 자료는 포트별로 구분됩니다. 작업이 끝나면 해당 터미널에서 `Ctrl+C`로 종료합니다. 진행 중인 요청을 멈추고 정리한 뒤 꺼지므로 길면 15초쯤 걸립니다.
- 브라우저는 이 컴퓨터의 서버에 연결하며, 선생님이 단추를 눌러 요청할 때만 구글 설문 만들기와 구글 시트(드라이브 저장·불러오기) 서비스에도 연결합니다. 서버가 가린 요청을 구독 도구에 넘기면 해당 모델 서비스에서 처리합니다. 원본 설문은 직접 올리고 학번·이름 가림을 확인합니다. 외부 전송이 금지된 자료는 사용하지 않습니다.

## 설치 확인

저장소 최상위에서 `npm test -- tests/skill tests/app/skillData.test.ts`를 실행합니다. 실제 학생 자료 없이 연결부와 규칙 생성물을 검사합니다.

화면 없이 과목 세특을 일괄 작성할 때는 [스킬의 일괄 작성 절차](SKILL.md#화면-없이-돌리기)를 따릅니다. 기존 `skills/seteuk-studio/scripts/run.mjs` 경로도 계속 사용할 수 있습니다.
