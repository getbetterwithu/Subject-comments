<#
학생부 작업실 설치(윈도우). 관리자 권한이 필요 없고, 다시 돌리면 새 판으로 바꾸기만 합니다.
  -Ai gpt|claude|google|none   함께 준비할 AI. 이미 있으면 건드리지 않습니다. 없으면 단추 창에서 고릅니다.
  -AiOnly                      AI만 설치하고 로그인 창을 띄웁니다(학생부 작업실 「설정」에서 AI를 더할 때).
  -Uninstall                   학생부 작업실을 지웁니다(AI 도구와 브라우저에 있는 작업은 그대로).
놓이는 자리: %LOCALAPPDATA%\SeteukStudio (app 프로그램, settings 설정, logs 기록, node 필요할 때만)
끝난 번호: 0 다 됨, 1 설치 못 함, 2 학생부 작업실은 됐지만 AI 준비가 안 됨, 3 이 창에서는 설치할 수 없음
#>
param(
  [ValidateSet('', 'gpt', 'claude', 'google', 'none')][string]$Ai = '',
  [switch]$Uninstall,
  [switch]$AiOnly,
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
$Link = Join-Path $Desktop '학생부 작업실.lnk'
# 앞 판의 바로가기 이름. 다시 설치하면 새 이름으로 바꿔 두 개가 생기지 않게 함
$OldLink = Join-Path $Desktop '세특 작업실.lnk'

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
    try { [IO.Directory]::Move($FromDir, $ToDir); return } catch { if ($i -ge 20) { throw '파일을 제자리에 옮기지 못했습니다. 학생부 작업실 창이 켜져 있으면 닫아 주세요.' }; Start-Sleep -Milliseconds 500 }
  }
}

# 「구독 중인 AI를 선택해 주세요」 창. 단추 하나를 누르면 그 AI로 정합니다. 창을 띄울 수 없으면 나중에 고릅니다.
function Select-Ai {
  try {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    [Windows.Forms.Application]::EnableVisualStyles()
    $font = New-Object Drawing.Font('Malgun Gothic', 11)
    $form = New-Object Windows.Forms.Form
    $form.Text = '학생부 작업실 설치'
    $form.StartPosition = 'CenterScreen'
    $form.FormBorderStyle = 'FixedDialog'
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true
    $form.ClientSize = New-Object Drawing.Size(460, 330)
    $form.Font = $font
    $title = New-Object Windows.Forms.Label
    $title.Text = '구독 중인 AI를 선택해 주세요'
    $title.Font = New-Object Drawing.Font('Malgun Gothic', 15, [Drawing.FontStyle]::Bold)
    $title.AutoSize = $true
    $title.Location = New-Object Drawing.Point(24, 20)
    $form.Controls.Add($title)
    $y = 70
    foreach ($item in @(@('gpt', 'ChatGPT'), @('claude', 'Claude'), @('google', 'Gemini(구글)'))) {
      $b = New-Object Windows.Forms.Button
      $b.Text = $item[1]
      $b.Tag = $item[0]
      $b.Font = New-Object Drawing.Font('Malgun Gothic', 13, [Drawing.FontStyle]::Bold)
      $b.Size = New-Object Drawing.Size(412, 50)
      $b.Location = New-Object Drawing.Point(24, $y)
      $b.Add_Click({ $form.Tag = $this.Tag; $form.Close() })
      $form.Controls.Add($b)
      $y += 58
    }
    $note = New-Object Windows.Forms.Label
    $note.Text = 'Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다.'
    $note.AutoSize = $true
    $note.ForeColor = [Drawing.Color]::DimGray
    $note.Location = New-Object Drawing.Point(24, ($y + 4))
    $form.Controls.Add($note)
    $later = New-Object Windows.Forms.Button
    $later.Text = '나중에 고르기'
    $later.Size = New-Object Drawing.Size(140, 34)
    $later.Location = New-Object Drawing.Point(296, ($y + 34))
    $later.Add_Click({ $form.Tag = 'none'; $form.Close() })
    $form.Controls.Add($later)
    $form.Tag = 'none'
    [void]$form.ShowDialog()
    $picked = [string]$form.Tag
    $form.Dispose()
    if ($picked -in 'gpt', 'claude', 'google') { return $picked }
  } catch { }
  return 'none'
}

# 이미 깔린 데스크톱 앱 안에 든 AI 프로그램. 실제로 열리는 것만 씁니다.
function Find-InApp([string]$Ai) {
  if ($SearchPath) { return $null }
  $list = @()
  try {
    if ($Ai -eq 'gpt') {
      foreach ($p in @(Get-AppxPackage OpenAI.Codex -ErrorAction SilentlyContinue)) { $list += Join-Path $p.InstallLocation 'app\resources\codex.exe' }
      $list += @(Get-ChildItem (Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin\*\codex.exe') -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | ForEach-Object FullName)
    }
    if ($Ai -eq 'claude') {
      $list += @(Get-ChildItem (Join-Path $env:APPDATA 'Claude\claude-code\*\claude.exe') -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | ForEach-Object FullName)
    }
    if ($Ai -eq 'google') {
      foreach ($d in (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\bin'), (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\resources\app\bin')) {
        foreach ($n in 'agy.exe', 'agy.cmd') { $list += Join-Path $d $n }
      }
    }
  } catch { }
  foreach ($exe in $list) { if ([IO.File]::Exists($exe) -and (Test-Runs $exe)) { return $exe } }
  return $null
}

# 그 AI의 공식 로그인 창을 새 창으로 띄웁니다. 선생님은 열린 브라우저에서 「허용」만 누르면 됩니다.
function Open-Login([string]$Exe, [string[]]$LoginArgs) {
  if ([Console]::IsInputRedirected -or $TestAiInstaller) { return }
  try {
    Say '로그인 창을 띄웁니다. 열린 브라우저에서 로그인하고 「허용」을 눌러 주세요.'
    Start-Process -FilePath $Exe -ArgumentList $LoginArgs | Out-Null
  } catch { Say '로그인 창을 띄우지 못했습니다. 학생부 작업실 「설정」에서 「로그인 창 열기」를 눌러 주세요.' }
}

# ───── 지우기 ─────
if ($Uninstall) {
  if (Test-Running) { Stop-Setup '학생부 작업실이 켜져 있습니다. 그 창을 닫은 뒤 다시 해 주세요.' }
  foreach ($l in $Link, $OldLink) { if (Test-Path -LiteralPath $l) { Remove-Item -LiteralPath $l -Force } }
  foreach ($name in 'app', 'app.old', 'node', 'settings', 'logs') { Remove-Own (Join-Path $Root $name) }
  if ((Test-Path -LiteralPath $Root) -and -not (Get-ChildItem -LiteralPath $Root -Force)) { Remove-Item -LiteralPath $Root -Force }
  Say '학생부 작업실을 지웠습니다. AI 도구와 브라우저에 저장된 작업은 그대로 있습니다.'
  exit 0
}

# ───── 설치 ─────
# 코덱스의 샌드박스는 선생님 계정이 아닌 다른 계정으로 돌아 바탕화면이 다릅니다.
if ($env:USERNAME -like 'CodexSandbox*') { Stop-Setup '샌드박스 안에서는 설치할 수 없습니다. 승인을 받아 샌드박스 밖에서 다시 해 주세요.' 3 }
if (-not [Environment]::Is64BitOperatingSystem) { Stop-Setup '64비트 윈도우에서만 쓸 수 있습니다.' }
if (-not $Ai) {
  $Ai = 'none'
  # 입력이 막힌 곳(자동 시험)에서는 묻지 않고 건너뜁니다.
  if (-not [Console]::IsInputRedirected -and [Environment]::UserInteractive) { $Ai = Select-Ai }
}
if ($AiOnly -and $Ai -eq 'none') { Stop-Setup '설치할 AI를 고르지 않았습니다.' }

if (-not $AiOnly) {
New-Item -ItemType Directory -Force $Root | Out-Null
$Work = Join-Path $Root ('new-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $Work | Out-Null
try {
  # AI 앱에 따라 여기서 쓴 파일이 그 앱만 보는 자리로 옮겨집니다. 그러면 바탕화면에서 열 수 없으므로 멈춥니다.
  $mark = Split-Path $Work -Leaf
  if (Get-Item -Path (Join-Path $env:LOCALAPPDATA "Packages\*\LocalCache\Local\SeteukStudio\$mark") -ErrorAction SilentlyContinue) {
    Stop-Setup '이 앱 안에서는 설치할 수 없습니다. 시작 단추에서 「PowerShell」을 열고 설치 안내 맨 아래의 한 줄을 붙여 넣어 주세요.' 3
  }

  # 1. 학생부 작업실
  Save-File $From 'version.json' (Join-Path $Work 'version.json')
  $new = [IO.File]::ReadAllText((Join-Path $Work 'version.json')) | ConvertFrom-Json
  if ($new.file -notmatch '^seteuk-studio-[\w.-]+\.zip$' -or $new.sha256 -notmatch '^[0-9a-f]{64}$') { throw '판 정보의 모양이 다릅니다.' }
  $have = ''
  try { $have = ([IO.File]::ReadAllText((Join-Path $App 'version.json')) | ConvertFrom-Json).version } catch { }
  $whole = @('server.mjs', 'index.html', 'start.cmd', 'login-window.mjs', 'studio.ico' | Where-Object { -not [IO.File]::Exists((Join-Path $App $_)) }).Count -eq 0
  if ($have -eq $new.version -and $whole) { Say "학생부 작업실: 이미 새 판입니다($have)." }
  else {
    Say '학생부 작업실: 받는 중입니다.'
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
    Say "학생부 작업실: 설치했습니다($($new.version))."
    if ($have -and (Test-Running)) { Say '켜져 있던 학생부 작업실 창은 닫고 다시 눌러야 새 판으로 바뀝니다.' }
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
    Say '실행 도구: 학생부 작업실 폴더 안에 두었습니다.'
  }

  # 3. 바탕화면 아이콘. conhost는 따옴표를 바꿔 넘기므로 시작 폴더를 기준으로 적습니다. 주소는 %LOCALAPPDATA%로 적어 한글 사용자 이름에서도 깨지지 않게 하고, 영문 이름으로 만든 뒤 바꿉니다.
  $shell = New-Object -ComObject WScript.Shell
  $made = Join-Path $Work 'studio.lnk'
  $s = $shell.CreateShortcut($made)
  $s.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
  $s.Arguments = 'cmd.exe /d /c app\start.cmd'
  $s.WorkingDirectory = '%LOCALAPPDATA%\SeteukStudio'
  $s.IconLocation = '%LOCALAPPDATA%\SeteukStudio\app\studio.ico,0'
  $s.Description = '학생부 작업실'
  $s.Save()
  if (-not [IO.Directory]::Exists($Desktop)) { throw '바탕화면을 찾지 못했습니다.' }
  # 앞 판 바로가기가 있으면 지우지 않고 새 이름으로 옮긴 뒤 새 내용으로 덮어씀
  if (Test-Path -LiteralPath $OldLink) { Move-Item -LiteralPath $OldLink -Destination $Link -Force }
  [IO.File]::Copy($made, $Link, $true)
  Say '바탕화면: 「학생부 작업실」 아이콘을 두었습니다.'
} catch {
  Say "설치하지 못했습니다. $($_.Exception.GetBaseException().Message)"
  Say '인터넷이 되는지 보고 한 번 더 해 주세요. 전에 하던 작업은 그대로 있습니다.'
  exit 1
} finally {
  if (Test-Path -LiteralPath $Work) { Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue }
}
}

# 4. 고른 AI(있으면 건드리지 않음). 데스크톱 앱 안에 든 것이 있으면 그것을 쓰고, 없을 때만 공식 설치 프로그램으로 설치합니다.
if ($Ai -ne 'none') {
  $tool = @{
    gpt    = @{ Label = 'ChatGPT'; Name = 'codex'; Login = @('login'); Url = 'https://chatgpt.com/codex/install.ps1'; Dir = Join-Path $env:LOCALAPPDATA 'Programs\OpenAI\Codex\bin' }
    claude = @{ Label = 'Claude'; Name = 'claude'; Login = @('auth', 'login'); Url = 'https://claude.ai/install.ps1'; Dir = Join-Path $env:USERPROFILE '.local\bin' }
    google = @{ Label = 'Gemini(구글)'; Name = 'agy'; Login = @('login'); Url = 'https://antigravity.google/cli/install.ps1'; Dir = Join-Path $env:LOCALAPPDATA 'agy\bin' }
  }[$Ai]
  $found = Find-Tool $tool.Name @($tool.Dir)
  if (-not $found) { $found = Find-InApp $Ai; if ($found) { Say "$($tool.Label): 이 컴퓨터의 앱 안에 든 것을 씁니다." } }
  if ($found) {
    Say "$($tool.Label): 이미 있어 그대로 씁니다."
    if ($AiOnly) { Open-Login $found $tool.Login }
  }
  else {
    Say "$($tool.Label): 공식 설치 프로그램으로 설치하는 중입니다. 몇 분 걸릴 수 있습니다."
    $env:CODEX_NON_INTERACTIVE = '1'
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($TestAiInstaller) { & $ps -NoProfile -ExecutionPolicy Bypass -File $TestAiInstaller | Out-Host }
    else { & $ps -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; irm $($tool.Url) | iex" | Out-Host }
    $got = Find-Tool $tool.Name @($tool.Dir)
    if ($got) {
      Say "$($tool.Label): 설치했습니다."
      Open-Login $got $tool.Login
    }
    else {
      Say "$($tool.Label): 설치하지 못했습니다. 학생부 작업실 「설정」에서 다른 AI를 고르거나, 나중에 한 번 더 해 주세요."
      exit 2
    }
  }
}
if ($AiOnly) {
  Say '다 됐습니다. 로그인을 마친 뒤 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
  if (-not [Console]::IsInputRedirected) { Start-Sleep -Seconds 6 }
  exit 0
}
Say '다 됐습니다. 바탕화면의 「학생부 작업실」을 눌러 주세요.'
exit 0
