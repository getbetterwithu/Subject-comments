<#
세특 작업실 설치(윈도우). 관리자 권한이 필요 없고, 다시 돌리면 새 판으로 바꾸기만 합니다.
  -Ai gpt|claude|google|none   함께 준비할 AI. 이미 있으면 건드리지 않습니다.
  -Uninstall                   세특 작업실을 지웁니다(AI 도구와 브라우저에 있는 작업은 그대로).
놓이는 자리: %LOCALAPPDATA%\SeteukStudio (app 프로그램, settings 설정, logs 기록, node 필요할 때만)
끝난 번호: 0 다 됨, 1 설치 못 함, 2 세특 작업실은 됐지만 AI 준비가 안 됨, 3 이 창에서는 설치할 수 없음
#>
param(
  [ValidateSet('', 'gpt', 'claude', 'google', 'none')][string]$Ai = '',
  [switch]$Uninstall,
  # 아래는 시험용
  [string]$From = 'https://getbetterwithu.github.io/Subject-comments/download',
  [string]$Desktop = '',
  [string]$SearchPath = '',
  [string]$TestAiInstaller = '',
  [switch]$OwnNode
)
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ([Console]::IsOutputRedirected) { [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false }
if ($PSVersionTable.PSVersion.Major -le 5) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  # 새 파워셸에서 불렸을 때 그쪽 모듈을 잘못 읽지 않게 함
  $env:PSModulePath = [Environment]::GetEnvironmentVariable('PSModulePath', 'Machine')
}
[void][Reflection.Assembly]::LoadWithPartialName('System.IO.Compression.FileSystem')

$NodeMin = [Version]'22.12.0'
$Root = Join-Path $env:LOCALAPPDATA 'SeteukStudio'
$App = Join-Path $Root 'app'
$OwnNodeExe = Join-Path $Root 'node\node.exe'
if (-not $Desktop) { $Desktop = [Environment]::GetFolderPath('Desktop') }
$Link = Join-Path $Desktop '세특 작업실.lnk'

function Say([string]$Text) { Write-Host "  $Text" }
function Stop-Setup([string]$Text, [int]$Code = 1) { Say $Text; exit $Code }

function Get-Sha256([string]$File) {
  $sha = [Security.Cryptography.SHA256]::Create()
  $stream = [IO.File]::OpenRead($File)
  try { ([BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant() } finally { $stream.Dispose(); $sha.Dispose() }
}

function Save-File([string]$Base, [string]$Name, [string]$To) {
  if ($Base -match '^https://') { Invoke-WebRequest "$Base/$Name" -OutFile $To -UseBasicParsing }
  elseif ($Base -match '^[a-z]+://') { throw 'https 주소만 씁니다.' }
  else { Copy-Item -LiteralPath (Join-Path $Base $Name) -Destination $To }
}

# 바탕화면에서 누를 때와 같은 PATH(컴퓨터에 저장된 값)를 봅니다. AI 앱 안에만 있는 node를 잘못 고르지 않기 위해서입니다.
function Get-SearchDirs {
  $saved = $SearchPath
  if (-not $saved) { $saved = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') }
  $saved -split ';' | ForEach-Object { [Environment]::ExpandEnvironmentVariables($_.Trim().Trim('"')) } | Where-Object { $_ -match '^([A-Za-z]:|\\)\\' }
}
function Find-Tool([string]$Name, [string[]]$More = @()) {
  foreach ($dir in @(Get-SearchDirs) + $More) {
    foreach ($ext in '.exe', '.cmd') {
      $file = [IO.Path]::Combine($dir, $Name + $ext)
      if ([IO.File]::Exists($file)) { return $file }
    }
  }
}
function Test-Runs([string]$Exe) {
  try { $null = & $Exe --version 2>&1; return $LASTEXITCODE -eq 0 } catch { return $false }
}
function Test-Node([string]$Exe) {
  if (-not $Exe -or -not [IO.File]::Exists($Exe)) { return $false }
  try { $v = [string](& $Exe --version); return $v -match '^v(\d+\.\d+\.\d+)$' -and [Version]$Matches[1] -ge $NodeMin } catch { return $false }
}
function Test-Running {
  $all = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue)
  return @($all | Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf((Join-Path $App 'server.mjs'), [StringComparison]::OrdinalIgnoreCase) -ge 0 }).Count -gt 0
}
# 안에 다른 곳으로 이어진 폴더가 있으면 따라가지 않도록 링크는 그대로 둡니다.
function Remove-Own([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { return }
  if ((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { return }
  Remove-Item -LiteralPath $Path -Recurse -Force
}

# 방금 받은 파일은 백신이 살펴보느라 잠깐 옮겨지지 않을 수 있어 몇 번 다시 합니다.
function Move-Own([string]$FromDir, [string]$ToDir) {
  for ($i = 1; ; $i++) {
    try { [IO.Directory]::Move($FromDir, $ToDir); return } catch { if ($i -ge 20) { throw '파일을 제자리에 옮기지 못했습니다. 세특 작업실 창이 켜져 있으면 닫아 주세요.' }; Start-Sleep -Milliseconds 500 }
  }
}

# ───── 지우기 ─────
if ($Uninstall) {
  if (Test-Running) { Stop-Setup '세특 작업실이 켜져 있습니다. 그 창을 닫은 뒤 다시 해 주세요.' }
  if (Test-Path -LiteralPath $Link) { Remove-Item -LiteralPath $Link -Force }
  foreach ($name in 'app', 'app.old', 'node', 'settings', 'logs') { Remove-Own (Join-Path $Root $name) }
  if ((Test-Path -LiteralPath $Root) -and -not (Get-ChildItem -LiteralPath $Root -Force)) { Remove-Item -LiteralPath $Root -Force }
  Say '세특 작업실을 지웠습니다. AI 도구와 브라우저에 저장된 작업은 그대로 있습니다.'
  exit 0
}

# ───── 설치 ─────
# 코덱스의 샌드박스는 선생님 계정이 아닌 다른 계정으로 돌아 바탕화면이 다릅니다.
if ($env:USERNAME -like 'CodexSandbox*') { Stop-Setup '샌드박스 안에서는 설치할 수 없습니다. 승인을 받아 샌드박스 밖에서 다시 해 주세요.' 3 }
if (-not [Environment]::Is64BitOperatingSystem) { Stop-Setup '64비트 윈도우에서만 쓸 수 있습니다.' }
if (-not $Ai) {
  $Ai = 'none'
  if (-not [Console]::IsInputRedirected) {
    Say '어떤 AI로 쓰시겠어요?  1 GPT   2 클로드   3 구글   (나중에 고르려면 그냥 엔터)'
    $Ai = switch (Read-Host '  번호') { '1' { 'gpt' } '2' { 'claude' } '3' { 'google' } default { 'none' } }
  }
}

New-Item -ItemType Directory -Force $Root | Out-Null
$Work = Join-Path $Root ('new-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $Work | Out-Null
try {
  # AI 앱에 따라 여기서 쓴 파일이 그 앱만 보는 자리로 옮겨집니다. 그러면 바탕화면에서 열 수 없으므로 멈춥니다.
  $mark = Split-Path $Work -Leaf
  if (Get-Item -Path (Join-Path $env:LOCALAPPDATA "Packages\*\LocalCache\Local\SeteukStudio\$mark") -ErrorAction SilentlyContinue) {
    Stop-Setup '이 앱 안에서는 설치할 수 없습니다. 시작 단추에서 「PowerShell」을 열고 설치 안내 맨 아래의 한 줄을 붙여 넣어 주세요.' 3
  }

  # 1. 세특 작업실
  Save-File $From 'version.json' (Join-Path $Work 'version.json')
  $new = [IO.File]::ReadAllText((Join-Path $Work 'version.json')) | ConvertFrom-Json
  if ($new.file -notmatch '^seteuk-studio-[\w.-]+\.zip$' -or $new.sha256 -notmatch '^[0-9a-f]{64}$') { throw '판 정보의 모양이 다릅니다.' }
  $have = ''
  try { $have = ([IO.File]::ReadAllText((Join-Path $App 'version.json')) | ConvertFrom-Json).version } catch { }
  $whole = @('server.mjs', 'index.html', 'start.cmd', 'login-window.mjs', 'studio.ico' | Where-Object { -not [IO.File]::Exists((Join-Path $App $_)) }).Count -eq 0
  if ($have -eq $new.version -and $whole) { Say "세특 작업실: 이미 새 판입니다($have)." }
  else {
    Say '세특 작업실: 받는 중입니다.'
    $zip = Join-Path $Work $new.file
    Save-File $From $new.file $zip
    if ((Get-Sha256 $zip) -ne $new.sha256) { throw '받은 파일이 원본과 다릅니다.' }
    $fresh = Join-Path $Work 'app'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $fresh)
    $old = Join-Path $Root 'app.old'
    Remove-Own $old
    if (Test-Path -LiteralPath $App) { Move-Own $App $old }
    try { Move-Own $fresh $App } catch { if (Test-Path -LiteralPath $old) { Move-Own $old $App }; throw }
    try { Remove-Own $old } catch { }
    Say "세특 작업실: 설치했습니다($($new.version))."
    if ($have -and (Test-Running)) { Say '켜져 있던 세특 작업실 창은 닫고 다시 눌러야 새 판으로 바뀝니다.' }
  }

  # 2. Node(없거나 오래됐을 때만, 이 폴더 안에만)
  if (Test-Node $OwnNodeExe) { Say '실행 도구: 이미 있습니다.' }
  elseif (-not $OwnNode -and (Test-Node (Find-Tool 'node'))) { Say '실행 도구: 이 컴퓨터에 있는 것을 씁니다.' }
  else {
    Say '실행 도구(Node.js): 공식 사이트에서 받는 중입니다.'
    $arch = if ("$env:PROCESSOR_ARCHITECTURE $env:PROCESSOR_ARCHITEW6432" -match 'ARM64') { 'arm64' } else { 'x64' }
    $base = 'https://nodejs.org/dist/latest-v24.x'
    $sums = Join-Path $Work 'SHASUMS256.txt'
    Save-File $base 'SHASUMS256.txt' $sums
    $line = [regex]::Match([IO.File]::ReadAllText($sums), "(?m)^([0-9a-f]{64})  (node-v[\d.]+-win-$arch\.zip)\s*$")
    if (-not $line.Success) { throw 'Node.js 파일 목록을 읽지 못했습니다.' }
    $zip = Join-Path $Work $line.Groups[2].Value
    Save-File $base $line.Groups[2].Value $zip
    if ((Get-Sha256 $zip) -ne $line.Groups[1].Value) { throw '받은 Node.js 파일이 원본과 다릅니다.' }
    $dir = Join-Path $Work 'node'
    New-Item -ItemType Directory $dir | Out-Null
    $archive = [IO.Compression.ZipFile]::OpenRead($zip)
    try {
      foreach ($entry in $archive.Entries) {
        if ($entry.FullName -match '^[^/]+/(node\.exe|LICENSE)$') { [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $dir $entry.Name)) }
      }
    } finally { $archive.Dispose() }
    if (-not (Test-Node (Join-Path $dir 'node.exe'))) { throw '받은 Node.js가 이 컴퓨터에서 열리지 않습니다.' }
    Remove-Own (Join-Path $Root 'node')
    Move-Own $dir (Join-Path $Root 'node')
    Say '실행 도구: 세특 작업실 폴더 안에 두었습니다.'
  }

  # 3. 바탕화면 아이콘. conhost는 따옴표를 바꿔 넘기므로 시작 폴더를 기준으로 적습니다. 주소는 %LOCALAPPDATA%로 적어 한글 사용자 이름에서도 깨지지 않게 하고, 영문 이름으로 만든 뒤 바꿉니다.
  $shell = New-Object -ComObject WScript.Shell
  $made = Join-Path $Work 'studio.lnk'
  $s = $shell.CreateShortcut($made)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $s.Arguments = 'cmd.exe /d /c app\start.cmd'
  $s.WorkingDirectory = '%LOCALAPPDATA%\SeteukStudio'
  $s.IconLocation = '%LOCALAPPDATA%\SeteukStudio\app\studio.ico,0'
  $s.Description = 'Seteuk Studio'
  $s.Save()
  if (-not [IO.Directory]::Exists($Desktop)) { throw '바탕화면을 찾지 못했습니다.' }
  [IO.File]::Copy($made, $Link, $true)
  Say '바탕화면: 「세특 작업실」 아이콘을 두었습니다.'
} catch {
  Say "설치하지 못했습니다. $($_.Exception.GetBaseException().Message)"
  Say '인터넷이 되는지 보고 한 번 더 해 주세요. 전에 하던 작업은 그대로 있습니다.'
  exit 1
} finally {
  if (Test-Path -LiteralPath $Work) { Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue }
}

# 4. 고른 AI(있으면 건드리지 않음)
if ($Ai -ne 'none') {
  $tool = @{
    gpt    = @{ Label = 'GPT'; Name = 'codex'; Url = 'https://chatgpt.com/codex/install.ps1'; Dir = Join-Path $env:LOCALAPPDATA 'Programs\OpenAI\Codex\bin' }
    claude = @{ Label = '클로드'; Name = 'claude'; Url = 'https://claude.ai/install.ps1'; Dir = Join-Path $env:USERPROFILE '.local\bin' }
    google = @{ Label = '구글'; Name = 'agy'; Url = 'https://antigravity.google/cli/install.ps1'; Dir = Join-Path $env:LOCALAPPDATA 'agy\bin' }
  }[$Ai]
  $found = Find-Tool $tool.Name @($tool.Dir)
  if (-not $found -and $Ai -eq 'gpt' -and -not $SearchPath) {
    # GPT 앱 안에 든 것을 쓸 수 있으면 따로 설치하지 않습니다.
    try {
      foreach ($p in @(Get-AppxPackage OpenAI.Codex)) {
        $exe = Join-Path $p.InstallLocation 'app\resources\codex.exe'
        if (Test-Runs $exe) { $found = $exe }
      }
    } catch { }
  }
  if ($found) { Say "$($tool.Label): 이미 있어 그대로 씁니다." }
  else {
    Say "$($tool.Label): 공식 설치 프로그램으로 설치하는 중입니다. 몇 분 걸릴 수 있습니다."
    $env:CODEX_NON_INTERACTIVE = '1'
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($TestAiInstaller) { & $ps -NoProfile -ExecutionPolicy Bypass -File $TestAiInstaller | Out-Host }
    else { & $ps -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; irm $($tool.Url) | iex" | Out-Host }
    if (Find-Tool $tool.Name @($tool.Dir)) { Say "$($tool.Label): 설치했습니다." }
    else {
      Say "$($tool.Label): 설치하지 못했습니다. 세특 작업실은 설치됐으니 화면에서 다른 AI를 고르거나, 나중에 한 번 더 해 주세요."
      exit 2
    }
  }
}
Say '다 됐습니다. 바탕화면의 「세특 작업실」을 눌러 주세요.'
exit 0
