#!/bin/bash
# 학생부 작업실 설치(맥). setup.ps1과 같은 차례이며 아직 맥에서 시험하지 않았다.
#   bash setup.sh gpt|claude|google|none     설치하거나 새 판으로 바꾸기
#   bash setup.sh gpt|claude|google ai-only  AI만 설치하고 로그인 창 띄우기(학생부 작업실 「설정」에서 AI를 더할 때)
#   bash setup.sh uninstall                  지우기(AI 도구와 브라우저에 있는 작업은 그대로)
# 놓이는 자리: ~/Library/Application Support/SeteukStudio
set -eu
ai=${1:-}
mode=${2:-}
from=${SETEUK_FROM:-https://getbetterwithu.github.io/Subject-comments/download}
root="$HOME/Library/Application Support/SeteukStudio"
link="$HOME/Desktop/학생부 작업실.command"
# 앞 판의 바로가기 이름. 다시 설치하면 새 이름으로 옮겨 두 개가 생기지 않게 함
old_link="$HOME/Desktop/세특 작업실.command"
say() { printf '  %s\n' "$1"; }
fail() { say "$1"; exit 1; }

if [ "$ai" = uninstall ]; then
  if pgrep -f "$root/app/server.mjs" >/dev/null 2>&1; then fail '학생부 작업실이 켜져 있습니다. 그 창을 닫은 뒤 다시 해 주세요.'; fi
  rm -f "$link" "$old_link"
  for d in app app.old node settings logs; do rm -rf "${root:?}/$d"; done
  rmdir "$root" 2>/dev/null || true
  say '학생부 작업실을 지웠습니다. AI 도구와 브라우저에 저장된 작업은 그대로 있습니다.'
  exit 0
fi
if [ -z "$ai" ]; then
  ai=none
  # 「구독 중인 AI를 선택해 주세요」 단추 창. 입력이 막힌 곳(자동 시험)에서는 건너뜀
  if [ -t 0 ] && command -v osascript >/dev/null 2>&1; then
    pick=$(osascript -e 'button returned of (display dialog "구독 중인 AI를 선택해 주세요" & return & return & "Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다." with title "학생부 작업실 설치" buttons {"ChatGPT", "Claude", "Gemini(구글)"})' 2>/dev/null || true)
    case "$pick" in ChatGPT) ai=gpt ;; Claude) ai=claude ;; Gemini*) ai=google ;; *) ai=none ;; esac
  fi
fi
case "$ai" in gpt|claude|google|none) ;; *) fail 'gpt, claude, google, none 가운데 하나를 적어 주세요.' ;; esac

if [ "$mode" = ai-only ] && [ "$ai" = none ]; then fail '설치할 AI를 고르지 않았습니다.'; fi

mkdir -p "$root"
work=$(mktemp -d "$root/new-XXXXXX")
trap 'rm -rf "${work:?}"' EXIT
get() { curl -fsSL "$1" -o "$2" || fail '받지 못했습니다. 인터넷이 되는지 보고 한 번 더 해 주세요.'; }
if [ "$mode" != ai-only ]; then
sum() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
field() { sed -n "s/^ *\"$1\": \"\([^\"]*\)\".*/\1/p" "$2"; }

# 1. 학생부 작업실
get "$from/version.json" "$work/version.json"
version=$(field version "$work/version.json"); file=$(field file "$work/version.json"); sha=$(field sha256 "$work/version.json")
[ -n "$version" ] || fail '판 정보의 모양이 다릅니다.'
echo "$file" | grep -Eq '^seteuk-studio-[A-Za-z0-9._-]+\.zip$' || fail '판 정보의 모양이 다릅니다.'
echo "$sha" | grep -Eq '^[0-9a-f]{64}$' || fail '판 정보의 모양이 다릅니다.'
studio_port=${SETEUK_PORT:-4780}
# 설치할 판과 다른 판의 학생부 작업실 서버가 떠 있으면 안전하게 끈다. 다른 프로그램은 건드리지 않는다.
stop_old_studio() {
  want_ver=$1
  base="http://127.0.0.1:$studio_port"
  ver_json=$(curl -fsS --max-time 2 "$base/api/version" 2>/dev/null || true)
  if printf '%s' "$ver_json" | grep -Eq '"app":[[:space:]]*"seteuk-studio"'; then
    cur_ver=$(printf '%s' "$ver_json" | sed -n 's/.*"version":[[:space:]]*"\([^"]*\)".*/\1/p')
    [ -n "$cur_ver" ] && [ "$cur_ver" = "$want_ver" ] && return 0
    say "학생부 작업실: 켜져 있는 옛 판 서버(${cur_ver:-이전 판})를 종료합니다."
    waited=0
    while true; do
      act=$(printf '%s' "$ver_json" | sed -n 's/.*"active":[[:space:]]*\([0-9][0-9]*\).*/\1/p')
      [ -z "$act" ] && act=0
      [ "$act" -eq 0 ] && break
      [ "$waited" -ge 15 ] && fail '진행 중인 AI 요청이 아직 끝나지 않아 실행 중인 학생부 작업실을 종료하지 못했습니다. 작업이 끝난 뒤 다시 설치해 주세요.'
      say "진행 중인 AI 요청(${act}건)이 끝나기를 기다립니다."
      sleep 1
      waited=$((waited + 1))
      ver_json=$(curl -fsS --max-time 2 "$base/api/version" 2>/dev/null || true)
      printf '%s' "$ver_json" | grep -Eq '"app":[[:space:]]*"seteuk-studio"' || return 0
    done
    curl -fsS --max-time 4 -X POST -H 'X-Seteuk-Control: 1' -H 'Content-Type: application/json' -d '{}' "$base/api/stop" >/dev/null 2>&1 || true
    i=0
    while [ "$i" -lt 10 ]; do
      sleep 1
      curl -fsS --max-time 1 "$base/api/version" >/dev/null 2>&1 || { say '학생부 작업실: 켜져 있던 옛 판 서버를 껐습니다. 작업 자료는 브라우저에 그대로 있습니다.'; return 0; }
      i=$((i + 1))
    done
  else
    page=$(curl -fsS --max-time 2 "$base/" 2>/dev/null || true)
    printf '%s' "$page" | grep -Eq '<title>(학생부 작업실|세특 작업실)</title>' || return 0
    say '학생부 작업실: 켜져 있는 옛 판 서버(이전 판)를 종료합니다.'
  fi
  if command -v lsof >/dev/null 2>&1; then
    for pid in $(lsof -nP -iTCP:"$studio_port" -sTCP:LISTEN -t 2>/dev/null || true); do
      cmdline=$(ps -p "$pid" -o command= 2>/dev/null || true)
      case "$cmdline" in
        *node*"$root/app/server.mjs"*) kill -TERM "$pid" 2>/dev/null || true ;;
      esac
    done
    i=0
    while [ "$i" -lt 5 ]; do
      sleep 1
      page=$(curl -fsS --max-time 1 "$base/" 2>/dev/null || true)
      printf '%s' "$page" | grep -Eq '<title>(학생부 작업실|세특 작업실)</title>' || { say '학생부 작업실: 켜져 있던 옛 판 서버를 껐습니다. 작업 자료는 브라우저에 그대로 있습니다.'; return 0; }
      i=$((i + 1))
    done
  fi
  fail '켜져 있는 옛 판 학생부 작업실 서버를 종료하지 못했습니다. 열려 있는 창을 닫은 뒤 다시 설치해 주세요.'
}
stop_old_studio "$version"
have=''; [ -f "$root/app/version.json" ] && have=$(field version "$root/app/version.json")
if [ "$have" = "$version" ] && [ -f "$root/app/server.mjs" ]; then say "학생부 작업실: 이미 새 판입니다($have)."
else
  get "$from/$file" "$work/$file"
  [ "$(sum "$work/$file")" = "$sha" ] || fail '받은 파일이 원본과 다릅니다.'
  rm -rf "${work:?}/app" && mkdir -p "$work/app"
  unzip -q "$work/$file" -d "$work/app"
  rm -rf "${root:?}/app.old"
  [ -d "$root/app" ] && mv "$root/app" "$root/app.old"
  mv "$work/app" "$root/app"
  rm -rf "${root:?}/app.old"
  say "학생부 작업실: 설치했습니다($version)."
fi

# 2. Node(없거나 오래됐을 때만, 이 폴더 안에만). 바탕화면에서 열 때의 PATH를 보려고 로그인 셸로 묻는다
ok_node() { "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)' >/dev/null 2>&1; }
if [ -x "$root/node/bin/node" ] && ok_node "$root/node/bin/node"; then say '실행 도구: 이미 있습니다.'
elif sys=$(/bin/zsh -lc 'command -v node' 2>/dev/null) && ok_node "$sys"; then say '실행 도구: 이 컴퓨터에 있는 것을 씁니다.'
else
  if [ "$(uname -m)" = arm64 ] || [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; else arch=x64; fi
  base=https://nodejs.org/dist/latest-v24.x
  get "$base/SHASUMS256.txt" "$work/sums"
  name=$(awk '{print $2}' "$work/sums" | grep -E "^node-v[0-9.]+-darwin-$arch\.tar\.gz$" | head -1)
  want=$(awk -v n="$name" '$2 == n {print $1}' "$work/sums")
  [ -n "$name" ] || fail 'Node.js 파일 목록을 읽지 못했습니다.'
  get "$base/$name" "$work/$name"
  [ "$(sum "$work/$name")" = "$want" ] || fail '받은 Node.js 파일이 원본과 다릅니다.'
  mkdir "$work/node"; tar -xzf "$work/$name" -C "$work/node" --strip-components 1
  ok_node "$work/node/bin/node" || fail '받은 Node.js가 이 컴퓨터에서 열리지 않습니다.'
  rm -rf "${root:?}/node"; mv "$work/node" "$root/node"
  say '실행 도구: 학생부 작업실 폴더 안에 두었습니다.'
fi

# 3. 바탕화면
if [ -e "$old_link" ]; then mv -f "$old_link" "$link"; fi
printf '#!/bin/zsh -l\nexec "$HOME/Library/Application Support/SeteukStudio/app/start.sh"\n' > "$link"
chmod +x "$link" "$root/app/start.sh" "$root/app/setup.sh"
say '바탕화면: 「학생부 작업실」을 두었습니다.'
fi

# 4. 고른 AI(있으면 건드리지 않음). 앱 안에 든 것도 찾고, 없을 때만 공식 설치 프로그램으로 설치한 뒤 로그인 창을 띄움
case "$ai" in
  gpt) cmd=codex; url=https://chatgpt.com/codex/install.sh; sh=sh; login='login' ;;
  claude) cmd=claude; url=https://claude.ai/install.sh; sh=bash; login='auth login' ;;
  google) cmd=agy; url=https://antigravity.google/cli/install.sh; sh=bash; login='login' ;;
  none) cmd='' ;;
esac
find_ai() {
  if [ -x "$HOME/.local/bin/$cmd" ]; then echo "$HOME/.local/bin/$cmd"; return 0; fi
  p=$(/bin/zsh -lc "command -v $cmd" 2>/dev/null) && [ -n "$p" ] && { echo "$p"; return 0; }
  for p in "$HOME/Library/Application Support/Claude/claude-code/"*/claude /Applications/Antigravity.app/Contents/Resources/app/bin/agy; do
    case "$p" in */"$cmd") [ -x "$p" ] && "$p" --version >/dev/null 2>&1 && { echo "$p"; return 0; } ;; esac
  done
  return 1
}
# 맥에는 timeout 명령이 없을 수 있어 셸만으로 시간 제한 실행(넘으면 종료)
run_with_timeout() {
  secs=$1; shift
  "$@" </dev/null >/dev/null 2>&1 &
  pid=$!
  end=$(( $(date +%s) + secs ))
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$(date +%s)" -ge "$end" ]; then
      kill "$pid" 2>/dev/null || true
      sleep 1
      kill -9 "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 124
    fi
    sleep 1
  done
  wait "$pid"
}
check_agy_login() {
  run_with_timeout "${2:-10}" "$1" login --status
}
login_state=''
open_login() {
  if [ ! -t 0 ]; then
    [ "$ai" = google ] && login_state=skipped
    return 0
  fi
  say '로그인 창을 띄웁니다. 열린 브라우저에서 로그인하고 「허용」을 눌러 주세요.'
  if [ "$ai" = google ]; then
    # 로그인 명령이 끝날 때까지 앞창에서 기다리지 않고 뒤에서 띄운 뒤(이메일 등 출력도 숨김) 상태 코드로 확인함
    # shellcheck disable=SC2086
    "$1" $login </dev/null >/dev/null 2>&1 &
    deadline=$(( $(date +%s) + ${SETEUK_LOGIN_WAIT_SEC:-180} ))
    while true; do
      rem=$(( deadline - $(date +%s) ))
      [ "$rem" -lt 1 ] && rem=1
      [ "$rem" -gt 10 ] && rem=10
      if check_agy_login "$1" "$rem"; then
        login_state=ok
        say '로그인되었습니다. 학생부 작업실에서 바로 쓸 수 있습니다.'
        return 0
      fi
      [ "$(date +%s)" -ge "$deadline" ] && break
      sleep 2
    done
    login_state=pending
    say '로그인 완료를 아직 확인하지 못했습니다. 로그인 창에서 「허용」을 누른 뒤 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
    return 0
  fi
  # shellcheck disable=SC2086
  "$1" $login || say '로그인을 마치지 못했습니다. 학생부 작업실 「설정」에서 「로그인 창 열기」를 눌러 주세요.'
}
if [ -n "$cmd" ]; then
  if found=$(find_ai); then
    if [ "$ai" = google ]; then
      if check_agy_login "$found" 10; then
        login_state=ok
        say 'AI: 이미 설치되어 있고 로그인되어 있습니다. 학생부 작업실에서 바로 쓸 수 있습니다.'
      else
        login_state=pending
        say 'AI: 이미 설치되어 있지만 아직 로그인되지 않았습니다.'
        open_login "$found"
      fi
    else
      say 'AI: 이미 있어 그대로 씁니다.'
      [ "$mode" = ai-only ] && open_login "$found"
    fi
  else
    get "$url" "$work/ai.sh"
    CODEX_NON_INTERACTIVE=1 "$sh" "$work/ai.sh" || true
    if found=$(find_ai); then
      if [ "$ai" = google ]; then
        # 설치 직후 시간 제한을 두고 한 번 실행해 초기 업데이트가 로그인·검사 전에 끝나도록 함
        run_with_timeout 15 "$found" --version || true
        if check_agy_login "$found" 10; then
          login_state=ok
          say 'AI: 설치했고 이미 로그인되어 있습니다. 학생부 작업실에서 바로 쓸 수 있습니다.'
        else
          login_state=pending
          say 'AI: 설치했습니다.'
          open_login "$found"
        fi
      else
        say 'AI: 설치했습니다.'
        open_login "$found"
      fi
    else say 'AI: 설치하지 못했습니다. 학생부 작업실 「설정」에서 다른 AI를 고르거나, 나중에 한 번 더 해 주세요.'; exit 2; fi
  fi
fi
if [ "$mode" = ai-only ]; then
  if [ "$ai" = google ] && [ "$login_state" != ok ]; then
    say '설치는 끝났지만 아직 구글 로그인이 남았습니다. 로그인 창에서 「허용」을 누른 뒤 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
  else
    say '다 됐습니다. 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
  fi
  exit 0
fi
if [ "$ai" = google ] && [ "$login_state" != ok ]; then
  say '설치는 끝났지만 아직 구글 로그인이 남았습니다. 바탕화면의 「학생부 작업실」을 열고 「설정」에서 로그인을 마쳐 주세요.'
else
  say '다 됐습니다. 바탕화면의 「학생부 작업실」을 눌러 주세요.'
fi
