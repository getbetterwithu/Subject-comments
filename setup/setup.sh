#!/bin/bash
# 세특 작업실 설치(맥). setup.ps1과 같은 차례이며 아직 맥에서 시험하지 않았다.
#   bash setup.sh gpt|claude|google|none     설치하거나 새 판으로 바꾸기
#   bash setup.sh uninstall                  지우기(AI 도구와 브라우저에 있는 작업은 그대로)
# 놓이는 자리: ~/Library/Application Support/SeteukStudio
set -eu
ai=${1:-}
from=${SETEUK_FROM:-https://getbetterwithu.github.io/Subject-comments/download}
root="$HOME/Library/Application Support/SeteukStudio"
link="$HOME/Desktop/세특 작업실.command"
say() { printf '  %s\n' "$1"; }
fail() { say "$1"; exit 1; }

if [ "$ai" = uninstall ]; then
  if pgrep -f "$root/app/server.mjs" >/dev/null 2>&1; then fail '세특 작업실이 켜져 있습니다. 그 창을 닫은 뒤 다시 해 주세요.'; fi
  rm -f "$link"
  for d in app app.old node settings logs; do rm -rf "${root:?}/$d"; done
  rmdir "$root" 2>/dev/null || true
  say '세특 작업실을 지웠습니다. AI 도구와 브라우저에 저장된 작업은 그대로 있습니다.'
  exit 0
fi
if [ -z "$ai" ]; then
  ai=none
  if [ -t 0 ]; then
    say '어떤 AI로 쓰시겠어요?  1 GPT   2 클로드   3 구글   (나중에 고르려면 그냥 엔터)'
    printf '  번호: '
    read -r pick || pick=''
    case "$pick" in 1) ai=gpt ;; 2) ai=claude ;; 3) ai=google ;; *) ai=none ;; esac
  fi
fi
case "$ai" in gpt|claude|google|none) ;; *) fail 'gpt, claude, google, none 가운데 하나를 적어 주세요.' ;; esac

mkdir -p "$root"
work=$(mktemp -d "$root/new-XXXXXX")
trap 'rm -rf "${work:?}"' EXIT
get() { curl -fsSL "$1" -o "$2" || fail '받지 못했습니다. 인터넷이 되는지 보고 한 번 더 해 주세요.'; }
sum() { shasum -a 256 "$1" | cut -d ' ' -f 1; }
field() { sed -n "s/^ *\"$1\": \"\([^\"]*\)\".*/\1/p" "$2"; }

# 1. 세특 작업실
get "$from/version.json" "$work/version.json"
version=$(field version "$work/version.json"); file=$(field file "$work/version.json"); sha=$(field sha256 "$work/version.json")
[ -n "$version" ] || fail '판 정보의 모양이 다릅니다.'
echo "$file" | grep -Eq '^seteuk-studio-[A-Za-z0-9._-]+\.zip$' || fail '판 정보의 모양이 다릅니다.'
echo "$sha" | grep -Eq '^[0-9a-f]{64}$' || fail '판 정보의 모양이 다릅니다.'
have=''; [ -f "$root/app/version.json" ] && have=$(field version "$root/app/version.json")
if [ "$have" = "$version" ] && [ -f "$root/app/server.mjs" ]; then say "세특 작업실: 이미 새 판입니다($have)."
else
  get "$from/$file" "$work/$file"
  [ "$(sum "$work/$file")" = "$sha" ] || fail '받은 파일이 원본과 다릅니다.'
  rm -rf "${work:?}/app" && mkdir -p "$work/app"
  unzip -q "$work/$file" -d "$work/app"
  rm -rf "${root:?}/app.old"
  [ -d "$root/app" ] && mv "$root/app" "$root/app.old"
  mv "$work/app" "$root/app"
  rm -rf "${root:?}/app.old"
  say "세특 작업실: 설치했습니다($version)."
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
  say '실행 도구: 세특 작업실 폴더 안에 두었습니다.'
fi

# 3. 바탕화면
printf '#!/bin/zsh -l\nexec "$HOME/Library/Application Support/SeteukStudio/app/start.sh"\n' > "$link"
chmod +x "$link" "$root/app/start.sh" "$root/app/setup.sh"
say '바탕화면: 「세특 작업실」을 두었습니다.'

# 4. 고른 AI(있으면 건드리지 않음)
case "$ai" in
  gpt) cmd=codex; url=https://chatgpt.com/codex/install.sh; sh=sh ;;
  claude) cmd=claude; url=https://claude.ai/install.sh; sh=bash ;;
  google) cmd=agy; url=https://antigravity.google/cli/install.sh; sh=bash ;;
  none) cmd='' ;;
esac
if [ -n "$cmd" ]; then
  if [ -x "$HOME/.local/bin/$cmd" ] || /bin/zsh -lc "command -v $cmd" >/dev/null 2>&1; then say 'AI: 이미 있어 그대로 씁니다.'
  else
    get "$url" "$work/ai.sh"
    CODEX_NON_INTERACTIVE=1 "$sh" "$work/ai.sh" || true
    if [ -x "$HOME/.local/bin/$cmd" ] || /bin/zsh -lc "command -v $cmd" >/dev/null 2>&1; then say 'AI: 설치했습니다.'
    else say 'AI: 설치하지 못했습니다. 세특 작업실은 설치됐으니 화면에서 다른 AI를 고르거나, 나중에 한 번 더 해 주세요.'; exit 2; fi
  fi
fi
say '다 됐습니다. 바탕화면의 「세특 작업실」을 눌러 주세요.'
