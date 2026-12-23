<#
학생부 작업실 설치(윈도우). 관리자 권한이 필요 없고(모두 %LOCALAPPDATA%와 내 바탕화면에만 씀), 다시 돌리면 새 판으로 바꾸기만 합니다.
그냥 돌리면 설치 창(시작 → AI 고르기 → 설치 중 → 완료)이 뜨고, 설치 일은 창 없는 파워셸이 이 파일을 -StatusFile로 다시 돌려 합니다.
  -Ai gpt|claude|google|none   함께 준비할 AI. 이미 있으면 건드리지 않습니다. 없으면 단추 창에서 고릅니다.
  -AiOnly                      AI만 설치하고 로그인 창을 띄웁니다(학생부 작업실 「설정」에서 AI를 더할 때, 앱이 창 없이 부름).
                               끝 코드: 0 됨, 1 고르지 않음, 2 AI 설치 안 됨.
  -Uninstall                   학생부 작업실을 지웁니다(AI 도구와 브라우저에 있는 작업은 그대로).
  -StatusFile <파일>           설치 창이 쓰는 것: 창 없이 설치하며 지금 단계를 이 파일(JSON)에 적습니다.
  -NoGui                       설치 창 없이 이 창에 글로 진행을 보입니다.
놓이는 자리: %LOCALAPPDATA%\SeteukStudio (app 프로그램, settings 설정, logs 기록, node 필요할 때만)
끝난 번호: 0 다 됨, 1 설치 못 함(설치 창에서 취소한 것 포함), 2 학생부 작업실은 됐지만 AI 준비가 안 됨, 3 이 창에서는 설치할 수 없음
#>
param(
  [ValidateSet('', 'gpt', 'claude', 'google', 'none')][string]$Ai = '',
  [switch]$Uninstall,
  [switch]$AiOnly,
  [string]$StatusFile = '',
  [switch]$NoGui,
  # 아래는 시험용
  [string]$From = 'https://getbetterwithu.github.io/Subject-comments/download',
  [string]$Desktop = '',
  [string]$SearchPath = '',
  [string]$TestAiInstaller = '',
  # agy 로그인 확인을 기다리는 최대 시간(초). 시험에서 줄여 씁니다.
  [int]$LoginWaitSec = 180,
  [switch]$OwnNode,
  [string]$TestSnap = '',
  [switch]$TestChild,
  [int]$Port = 4780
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

# 설치 창을 띄울지: 사람이 두 번 눌러 연 설치(입력이 막히지 않음)이고, AI만 더하기·지우기·창이 시킨 설치가 아닐 때
$Gui = -not ($Uninstall -or $AiOnly -or $StatusFile -or $NoGui -or $TestSnap -or $TestChild) -and -not [Console]::IsInputRedirected -and [Environment]::UserInteractive

function Say([string]$Text) { Write-Host "  $Text" }
# 설치 창이 읽는 지금 단계(app → node → link → ai → done). 반쯤 쓴 파일을 읽지 않게 다른 이름으로 쓴 뒤 바꿉니다.
$Status = [ordered]@{ step = 'start'; error = ''; aiState = ''; login = $false; loginState = '' }
function Set-Status([string]$Step, [hashtable]$More = @{}) {
  if (-not $StatusFile) { return }
  if ($Step) { $Status.step = $Step }
  foreach ($k in $More.Keys) { $Status[$k] = $More[$k] }
  try {
    $tmp = "$StatusFile.tmp"
    [IO.File]::WriteAllText($tmp, ($Status | ConvertTo-Json -Compress), (New-Object Text.UTF8Encoding $false))
    Move-Item -LiteralPath $tmp -Destination $StatusFile -Force
  } catch { }
}
function Stop-Setup([string]$Text, [int]$Code = 1) {
  Say $Text
  Set-Status 'error' @{ error = $Text }
  if ($Gui) { Show-Message $Text }
  exit $Code
}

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
function Test-OldStartCmd([string]$CmdLine, [string]$AppDir) {
  if (-not $CmdLine) { return $false }
  $norm = $CmdLine.Replace('/', '\')
  $abs = (Join-Path $AppDir 'start.cmd').Replace('/', '\')
  if ($norm.IndexOf($abs, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
  # 옛 바로가기: conhost.exe cmd.exe /d /c app\start.cmd (작업 폴더 %LOCALAPPDATA%\SeteukStudio)
  # 슬래시를 바꾸기 전 원문에서 /c를 확인해야 합니다(Replace('/', '\')는 /c를 \c로 바꿈).
  if ($CmdLine -match '(?i)(?:^|\s)/c\s+"?(?:\.[\\/])?app[\\/]start\.cmd"?(?:\s|$)') { return $true }
  return $false
}
# 이 포트를 연 우리 앱의 node.exe(server.mjs) PID와, 그 부모가 옛 바로가기의 cmd.exe(app\start.cmd)일 때 그 cmd.exe·conhost.exe PID만 찾습니다.
function Get-StudioListenerPids([int]$ListenPort = $Port) {
  if ($ListenPort -le 0) { return @() }
  $target = (Join-Path $App 'server.mjs').Replace('/', '\')
  $ids = @()
  try {
    $ids = @(Get-NetTCPConnection -LocalPort $ListenPort -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
  } catch { }
  if (-not $ids.Count) { return @() }
  $nodePids = @()
  $extraPids = @()
  foreach ($procId in $ids) {
    $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    if ($p -and $p.Name -eq 'node.exe' -and $p.CommandLine -and $p.CommandLine.Replace('/', '\').IndexOf($target, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
      $nodePids += [int]$procId
      if ($p.ParentProcessId -gt 0) {
        $par = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" -ErrorAction SilentlyContinue
        if ($par -and $par.Name -ieq 'cmd.exe' -and (Test-OldStartCmd $par.CommandLine $App)) {
          $extraPids += [int]$par.ProcessId
          if ($par.ParentProcessId -gt 0) {
            $gp = Get-CimInstance Win32_Process -Filter "ProcessId=$($par.ParentProcessId)" -ErrorAction SilentlyContinue
            if ($gp -and $gp.Name -ieq 'conhost.exe' -and (Test-OldStartCmd $gp.CommandLine $App)) {
              $extraPids += [int]$gp.ProcessId
            }
          }
        }
      }
    }
  }
  return @($nodePids + ($extraPids | Select-Object -Unique))
}
function Get-StudioProbe([int]$ListenPort = $Port) {
  if ($ListenPort -le 0) { return @{ Running = $false; HasApi = $false; Version = ''; Active = 0 } }
  $base = "http://127.0.0.1:$ListenPort"
  try {
    $res = Invoke-RestMethod -Uri "$base/api/version" -Method Get -TimeoutSec 2 -ErrorAction Stop
    if ($res -and $res.app -eq 'seteuk-studio') {
      $ver = if ($res.version) { [string]$res.version } else { '' }
      $act = 0
      try { $act = [Math]::Max(0, [int]$res.active) } catch { }
      return @{ Running = $true; HasApi = $true; Version = $ver; Active = $act }
    }
  } catch { }
  try {
    $page = Invoke-WebRequest -Uri "$base/" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    $html = [string]$page.Content
    if ($html.Contains('<title>학생부 작업실</title>') -or $html.Contains('<title>세특 작업실</title>')) {
      return @{ Running = $true; HasApi = $false; Version = ''; Active = 0 }
    }
  } catch { }
  return @{ Running = $false; HasApi = $false; Version = ''; Active = 0 }
}
# 설치할 판과 다른 판의 학생부 작업실 서버가 떠 있으면 안전하게 끕니다. 다른 프로그램은 절대 끄지 않습니다.
function Stop-OldStudio([string]$NewVersion, [int]$ListenPort = $Port, [int]$WaitActiveSec = 15) {
  $probe = Get-StudioProbe $ListenPort
  if (-not $probe.Running) { return 'none' }
  if ($probe.HasApi -and $probe.Version -and $probe.Version -eq $NewVersion) { return 'same' }
  $oldLabel = if ($probe.Version) { $probe.Version } else { '이전 판' }
  Say "학생부 작업실: 켜져 있는 옛 판 서버($oldLabel)를 종료합니다."
  if ($probe.HasApi) {
    $deadline = (Get-Date).AddSeconds($WaitActiveSec)
    while ($probe.Running -and $probe.HasApi -and $probe.Active -gt 0 -and (Get-Date) -lt $deadline) {
      Say "진행 중인 AI 요청($($probe.Active)건)이 끝나기를 기다립니다."
      Start-Sleep -Milliseconds 1000
      $probe = Get-StudioProbe $ListenPort
    }
    if (-not $probe.Running) { return 'stopped' }
    if ($probe.HasApi -and $probe.Active -gt 0) { return 'busy' }
    try {
      $null = Invoke-RestMethod -Uri "http://127.0.0.1:$ListenPort/api/stop" -Method Post -Headers @{ 'X-Seteuk-Control' = '1' } -ContentType 'application/json' -Body '{}' -TimeoutSec 4 -ErrorAction Stop
      $stopEnd = (Get-Date).AddSeconds(10)
      while ((Get-Date) -lt $stopEnd) {
        Start-Sleep -Milliseconds 300
        if (-not (Get-StudioProbe $ListenPort).Running) { return 'stopped' }
      }
    } catch {
      if (-not (Get-StudioProbe $ListenPort).Running) { return 'stopped' }
    }
  }
  $pids = @(Get-StudioListenerPids $ListenPort)
  if (-not $pids.Count) { return 'failed' }
  foreach ($procId in $pids) {
    try { Stop-Process -Id $procId -Force -ErrorAction Stop } catch { }
  }
  $killEnd = (Get-Date).AddSeconds(5)
  while ((Get-Date) -lt $killEnd) {
    Start-Sleep -Milliseconds 250
    if (-not (Get-StudioProbe $ListenPort).Running) { return 'stopped' }
  }
  return 'failed'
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

function Get-AgyAppDirs {
  if ($SearchPath -or -not $env:LOCALAPPDATA) { return @() }
  return @(
    (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\bin'),
    (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\resources\app\bin')
  )
}

function Get-AgyExtraDirs {
  $dirs = @()
  if (-not $env:LOCALAPPDATA) { return $dirs }
  $dirs += Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links'
  $pkgRoot = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages'
  try {
    $pkgs = @(Get-ChildItem -LiteralPath $pkgRoot -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -like 'Google.AntigravityCLI_*' } |
      ForEach-Object FullName)
    $dirs += $pkgs
  } catch { }
  return $dirs
}

# 외부 CLI를 시간 제한 안에 실행합니다(넘으면 프로세스 트리를 끝내 설치가 멈추지 않게 함).
function Invoke-Bounded([string]$Exe, [string]$ArgLine, [int]$TimeoutSec = 10, [switch]$Capture) {
  $res = @{ Ok = $false; TimedOut = $false; ExitCode = -1; Output = '' }
  $proc = $null
  try {
    $psi = New-Object Diagnostics.ProcessStartInfo
    if ($Exe -match '\.(cmd|bat)$') {
      $psi.FileName = Join-Path $env:SystemRoot 'System32\cmd.exe'
      $psi.Arguments = "/d /s /c `"`"$Exe`" $ArgLine`""
    }
    else {
      $psi.FileName = $Exe
      $psi.Arguments = $ArgLine
    }
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $proc = New-Object Diagnostics.Process
    $proc.StartInfo = $psi
    if (-not $proc.Start()) { return $res }
    try { $proc.StandardInput.Close() } catch { }
    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    if (-not $proc.WaitForExit([Math]::Max(1, $TimeoutSec) * 1000)) {
      $res.TimedOut = $true
      try {
        $tk = Join-Path $env:SystemRoot 'System32\taskkill.exe'
        Start-Process -FilePath $tk -ArgumentList @('/PID', [string]$proc.Id, '/T', '/F') -WindowStyle Hidden -Wait | Out-Null
      } catch {
        try { $proc.Kill() } catch { }
      }
      return $res
    }
    $proc.WaitForExit()
    $res.ExitCode = $proc.ExitCode
    $res.Ok = ($proc.ExitCode -eq 0)
    if ($Capture) { $res.Output = $outTask.GetAwaiter().GetResult() }
    else { $null = $outTask.GetAwaiter().GetResult() }
    $null = $errTask.GetAwaiter().GetResult()
  } catch { } finally {
    if ($proc) { $proc.Dispose() }
  }
  return $res
}

function Get-AgyVersion([string]$Exe, [int]$TimeoutSec = 10) {
  $r = Invoke-Bounded $Exe '--version' $TimeoutSec -Capture
  if (-not $r.Ok) { return $null }
  if ($r.Output -match '(\d+)\.(\d+)(?:\.(\d+))?') {
    $maj = [int]$Matches[1]; $min = [int]$Matches[2]; $pat = if ($Matches[3]) { [int]$Matches[3] } else { 0 }
    return [Version]::new($maj, $min, $pat)
  }
  return [Version]::new(0, 0, 0)
}

# 여러 곳에 agy가 있으면(PATH·agy\bin·WinGet·앱 bin) --version 판 번호가 가장 높은 것을 고릅니다.
function Find-BestAgy([string[]]$MoreDirs = @()) {
  $seen = New-Object 'Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
  $bestExe = $null
  $bestVer = $null
  foreach ($dir in @(Get-SearchDirs) + $MoreDirs + @(Get-AgyExtraDirs) + @(Get-AgyAppDirs)) {
    if (-not $dir) { continue }
    foreach ($ext in '.exe', '.cmd') {
      $file = [IO.Path]::Combine($dir, 'agy' + $ext)
      if (-not [IO.File]::Exists($file)) { continue }
      if (-not $seen.Add($file)) { continue }
      $ver = Get-AgyVersion $file 10
      if ($null -eq $ver) { continue }
      if ($null -eq $bestVer -or $ver -gt $bestVer) {
        $bestVer = $ver
        $bestExe = $file
      }
    }
  }
  return $bestExe
}

# agy 로그인 여부만 끝 코드로 봅니다(시간 제한을 두고, 이메일이 섞일 수 있는 출력은 버림).
function Test-AgyLogin([string]$Exe, [int]$TimeoutSec = 10) {
  $r = Invoke-Bounded $Exe 'login --status' $TimeoutSec
  return $r.Ok
}

# 그 AI의 공식 로그인 창을 새 창으로 띄웁니다. 선생님은 열린 브라우저에서 「허용」만 누르면 됩니다.
# 앱 「설정」에서 부른 설치(-AiOnly)는 창 없이 돌아 입력이 막혀 있어도 로그인 창을 띄웁니다.
# agy는 창을 띄운 것만으로 로그인 완료로 적지 않고, 제한 시간 안에 login --status로 실제 결과를 확인합니다.
function Open-Login([string]$Exe, [string[]]$LoginArgs) {
  if ($TestAiInstaller -or ([Console]::IsInputRedirected -and -not $AiOnly)) { return }
  $isAgy = [IO.Path]::GetFileNameWithoutExtension($Exe) -ieq 'agy'
  try {
    if ($isAgy) {
      Set-Status '' @{ login = $false; loginState = 'waiting' }
      Say '로그인 창을 띄웁니다. 열린 브라우저에서 로그인하고 「허용」을 눌러 주세요.'
      Start-Process -FilePath $Exe -ArgumentList $LoginArgs | Out-Null
      $waitSec = [Math]::Max(1, $LoginWaitSec)
      $stepMs = if ($waitSec -le 10) { 300 } else { 2000 }
      $deadline = (Get-Date).AddSeconds($waitSec)
      while ((Get-Date) -lt $deadline) {
        $rem = [Math]::Max(1, [Math]::Min(10, [int][Math]::Ceiling(($deadline - (Get-Date)).TotalSeconds)))
        if (Test-AgyLogin $Exe $rem) {
          Set-Status '' @{ login = $true; loginState = 'ok' }
          Say '로그인되었습니다. 학생부 작업실에서 바로 쓸 수 있습니다.'
          return
        }
        Start-Sleep -Milliseconds $stepMs
      }
      if (Test-AgyLogin $Exe 3) {
        Set-Status '' @{ login = $true; loginState = 'ok' }
        Say '로그인되었습니다. 학생부 작업실에서 바로 쓸 수 있습니다.'
        return
      }
      Set-Status '' @{ login = $false; loginState = 'pending' }
      Say '로그인 완료를 아직 확인하지 못했습니다. 로그인 창에서 「허용」을 누른 뒤 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
      return
    }
    Say '로그인 창을 띄웁니다. 열린 브라우저에서 로그인하고 「허용」을 눌러 주세요.'
    Start-Process -FilePath $Exe -ArgumentList $LoginArgs | Out-Null
    Set-Status '' @{ login = $true }
  } catch {
    if ($isAgy) { Set-Status '' @{ login = $false; loginState = 'pending' } }
    Say '로그인 창을 띄우지 못했습니다. 학생부 작업실 「설정」에서 「로그인 창 열기」를 눌러 주세요.'
  }
}

# ───── 설치 창(그래픽) ─────
# 시작 → 구독 중인 AI 고르기 → 설치 중 → 완료. 설치는 창 없는 다른 파워셸이 이 파일을 -StatusFile로 다시 돌려 하고,
# 이 창은 그 파일에 적힌 단계를 읽어 진행 막대와 단계 표시만 바꿉니다(창이 멈추지 않게).
$WizIco = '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'
$WizPng = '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'

function Show-Message([string]$Text) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [void][Windows.Forms.MessageBox]::Show($Text, '학생부 작업실 설치', 'OK', 'Warning')
  } catch { }
}

function New-Wizard {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  if (-not ($TestSnap -or $TestChild)) {
    try {
      Add-Type -Namespace SeteukSetup -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
      [void][SeteukSetup.Dpi]::SetProcessDPIAware()
    } catch { }
  }
  [Windows.Forms.Application]::EnableVisualStyles()
  $probe = [Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
  $script:S = [Math]::Max(1.0, $probe.DpiX / 96.0)
  $probe.Dispose()

  $rgb = { param($h) [Drawing.Color]::FromArgb([Convert]::ToInt32($h.Substring(0, 2), 16), [Convert]::ToInt32($h.Substring(2, 2), 16), [Convert]::ToInt32($h.Substring(4, 2), 16)) }
  $script:C = @{}
  foreach ($p in @(
      @('teal', '134E55'), @('tealDark', '0E3B40'), @('tealLight', '1A6169'), @('tealSoft', 'DCF0EE'), @('tealLine', 'A9D4D0'),
      @('ink', '16202A'), @('ink2', '2D3B48'), @('muted', '52616E'), @('line', 'D7E0DE'), @('lineStrong', 'BFCAC7'),
      @('rule', 'E7ECEB'), @('soft', 'F5F8F7'), @('brass', 'C9A66B'), @('warn', '9A6012'), @('warnSoft', 'FBF4E6'),
      @('warnLine', 'EBD3A5'), @('danger', 'B42318'), @('dangerSoft', 'FDF2F1'), @('ok', '1E7A52'), @('white', 'FFFFFF'))) {
    $script:C[$p[0]] = & $rgb $p[1]
  }
  $font = { param([float]$size, [bool]$bold) New-Object Drawing.Font('Malgun Gothic', $size, $(if ($bold) { [Drawing.FontStyle]::Bold } else { [Drawing.FontStyle]::Regular })) }
  $script:F = @{
    title = & $font 15 $true; lead = & $font 10 $false; body = & $font 10 $false; bodyB = & $font 10 $true
    small = & $font 9 $false; brand = & $font 11 $true; step = & $font 9.5 $false; stepB = & $font 9.5 $true; btn = & $font 10 $true; mark = & $font 9 $true
  }
  $script:Mark = [Drawing.Image]::FromStream((New-Object IO.MemoryStream (, [Convert]::FromBase64String($WizPng))))
  $script:W = @{ Page = 'start'; Ai = ''; Pct = 0.0; Step = ''; Spin = 0; Hover = ''; Notice = ''; Proc = $null; StatusPath = ''; Code = 1; Error = ''; AiState = ''; Login = $false; LoginState = ''; Hits = (New-Object Collections.ArrayList) }
  if ($Ai -in 'gpt', 'claude', 'google') { $script:W.Ai = $Ai }
}

function Px([double]$n) { [float]($n * $script:S) }
function New-Rect([double]$x, [double]$y, [double]$w, [double]$h) { New-Object Drawing.RectangleF (Px $x), (Px $y), (Px $w), (Px $h) }
function New-Round([Drawing.RectangleF]$r, [double]$rad) {
  $d = [Math]::Min((Px $rad) * 2, [Math]::Min($r.Width, $r.Height))
  $p = New-Object Drawing.Drawing2D.GraphicsPath
  if ($d -le 0) { $p.AddRectangle($r); return , $p }
  $p.AddArc($r.X, $r.Y, $d, $d, 180, 90)
  $p.AddArc($r.Right - $d, $r.Y, $d, $d, 270, 90)
  $p.AddArc($r.Right - $d, $r.Bottom - $d, $d, $d, 0, 90)
  $p.AddArc($r.X, $r.Bottom - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return , $p
}
function Get-Alpha([Drawing.Color]$c, [int]$a) { [Drawing.Color]::FromArgb($a, $c.R, $c.G, $c.B) }
# 한국어가 글자 중간에서 끊기지 않게 띄어쓰기 자리에서만 줄을 바꿈
function Get-Wrapped([string]$t, $font, [int]$width) {
  $out = New-Object Collections.Generic.List[string]
  $flags = [Windows.Forms.TextFormatFlags]'NoPadding, NoPrefix, SingleLine'
  $big = New-Object Drawing.Size 100000, 1000
  foreach ($para in ($t -split "`n")) {
    $line = ''
    foreach ($word in ($para -split ' ')) {
      $try = if ($line) { "$line $word" } else { $word }
      if ($line -and [Windows.Forms.TextRenderer]::MeasureText($try, $font, $big, $flags).Width -gt $width) { $out.Add($line); $line = $word }
      else { $line = $try }
    }
    $out.Add($line)
  }
  return ($out -join "`n")
}
# 흰 바탕 글자(윈도우 글꼴 그리기). 줄이 넘으면 띄어쓰기 자리에서 줄바꿈
function Write-Text($g, [string]$t, $font, [Drawing.Color]$color, [double]$x, [double]$y, [double]$w, [double]$h, [string]$align = 'left') {
  $flags = switch ($align) {
    'center' { [Windows.Forms.TextFormatFlags]'WordBreak, NoPadding, NoPrefix, HorizontalCenter' }
    'right' { [Windows.Forms.TextFormatFlags]'WordBreak, NoPadding, NoPrefix, Right' }
    'middle' { [Windows.Forms.TextFormatFlags]'NoPadding, NoPrefix, SingleLine, HorizontalCenter, VerticalCenter' }
    default { [Windows.Forms.TextFormatFlags]'WordBreak, NoPadding, NoPrefix' }
  }
  $r = New-Object Drawing.Rectangle ([int](Px $x)), ([int](Px $y)), ([int](Px $w)), ([int](Px $h))
  if ($align -ne 'middle') { $t = Get-Wrapped $t $font $r.Width }
  [Windows.Forms.TextRenderer]::DrawText($g, $t, $font, $r, $color, $flags)
}
# 색 바탕 위 글자(부드럽게)
function Write-Soft($g, [string]$t, $font, [Drawing.Color]$color, [double]$x, [double]$y) {
  $b = New-Object Drawing.SolidBrush $color
  $g.DrawString($t, $font, $b, (Px $x), (Px $y))
  $b.Dispose()
}
function Add-Hit([string]$act, [Drawing.RectangleF]$r, [bool]$on) { [void]$script:W.Hits.Add(@{ Act = $act; R = $r; On = $on }) }

function Draw-Check($g, [Drawing.Color]$color, [double]$cx, [double]$cy, [double]$size, [double]$width = 2) {
  $pen = New-Object Drawing.Pen $color, (Px $width)
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $k = $size / 16
  $pts = [Drawing.PointF[]]@(
    (New-Object Drawing.PointF (Px ($cx - 5 * $k)), (Px ($cy + 0.5 * $k))),
    (New-Object Drawing.PointF (Px ($cx - 1.5 * $k)), (Px ($cy + 4 * $k))),
    (New-Object Drawing.PointF (Px ($cx + 5 * $k)), (Px ($cy - 3.5 * $k))))
  $g.DrawLines($pen, $pts)
  $pen.Dispose()
}

# 단추. kind: primary(짙은 청록) / normal(흰 바탕 테두리) / ghost(글자만)
function Draw-Button($g, [string]$act, [string]$label, [double]$x, [double]$y, [double]$w, [string]$kind = 'normal', [bool]$on = $true) {
  $r = New-Rect $x $y $w 36
  $hover = $on -and $script:W.Hover -eq $act
  $path = New-Round $r 9
  if ($kind -eq 'primary') {
    $top = if ($hover) { $script:C.teal } else { $script:C.tealLight }
    $bottom = if ($hover) { $script:C.tealDark } else { $script:C.teal }
    if (-not $on) { $top = Get-Alpha $top 110; $bottom = Get-Alpha $bottom 110 }
    $br = New-Object Drawing.Drawing2D.LinearGradientBrush $r, $top, $bottom, 90
    $g.FillPath($br, $path); $br.Dispose()
    $fg = if ($on) { $script:C.white } else { Get-Alpha $script:C.white 220 }
  }
  elseif ($kind -eq 'ghost') {
    if ($hover) { $br = New-Object Drawing.SolidBrush $script:C.tealSoft; $g.FillPath($br, $path); $br.Dispose() }
    $fg = if ($hover) { $script:C.teal } else { $script:C.muted }
  }
  else {
    $br = New-Object Drawing.SolidBrush $(if ($hover) { $script:C.soft } else { $script:C.white })
    $g.FillPath($br, $path); $br.Dispose()
    $pen = New-Object Drawing.Pen $(if ($on) { $script:C.lineStrong } else { $script:C.line }), (Px 1)
    $g.DrawPath($pen, $path); $pen.Dispose()
    $fg = if ($on) { $script:C.ink } else { $script:C.lineStrong }
  }
  $path.Dispose()
  Write-Text $g $label $script:F.btn $fg $x $y $w 36 'middle'
  Add-Hit $act $r $on
}

# 왼쪽 띠: 이름과 단계
function Draw-Side($g) {
  $r = New-Rect 0 0 216 480
  $br = New-Object Drawing.Drawing2D.LinearGradientBrush $r, $script:C.tealLight, $script:C.tealDark, 100
  $g.FillRectangle($br, $r); $br.Dispose()
  # 왼쪽 위 금빛 빛
  $glow = New-Object Drawing.Drawing2D.GraphicsPath
  $glow.AddEllipse((New-Rect -150 -130 330 260))
  $pg = New-Object Drawing.Drawing2D.PathGradientBrush $glow
  $pg.CenterColor = Get-Alpha $script:C.brass 70
  $pg.SurroundColors = [Drawing.Color[]]@((Get-Alpha $script:C.brass 0))
  $g.FillPath($pg, $glow); $pg.Dispose(); $glow.Dispose()
  # 오른쪽 아래 둥근 무늬
  foreach ($ring in @(@(0, 34), @(26, 12), @(52, 7))) {
    $pen = New-Object Drawing.Pen (Get-Alpha $script:C.white $ring[1]), (Px $(if ($ring[0]) { 22 } else { 1 }))
    $o = $ring[0]
    $g.DrawEllipse($pen, (New-Rect (216 - 160 - $o) (480 - 160 - $o) (220 + 2 * $o) (220 + 2 * $o)))
    $pen.Dispose()
  }
  $g.DrawImage($script:Mark, (New-Rect 22 24 34 34))
  Write-Soft $g '학생부 작업실' $script:F.brand $script:C.white 64 30
  $steps = @(@('start', '시작'), @('ai', 'AI 고르기'), @('run', '설치'), @('done', '완료'))
  $now = @{ start = 0; ai = 1; run = 2; fail = 2; stop = 2; done = 3 }[$script:W.Page]
  for ($i = 0; $i -lt 4; $i++) {
    $y = 96 + $i * 36
    $dot = New-Rect 22 $y 22 22
    if ($i -lt $now -or ($i -eq 3 -and $script:W.Page -eq 'done')) {
      $br = New-Object Drawing.SolidBrush $script:C.brass; $g.FillEllipse($br, $dot); $br.Dispose()
      Draw-Check $g $script:C.tealDark 33 ($y + 11) 12 2
      $tc = Get-Alpha $script:C.white 215; $tf = $script:F.step
    }
    elseif ($i -eq $now) {
      $br = New-Object Drawing.SolidBrush $script:C.white; $g.FillEllipse($br, $dot); $br.Dispose()
      $nb = New-Object Drawing.SolidBrush $script:C.teal
      $sf = New-Object Drawing.StringFormat; $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
      $g.DrawString([string]($i + 1), $script:F.mark, $nb, $dot, $sf); $nb.Dispose()
      $tc = $script:C.white; $tf = $script:F.stepB
    }
    else {
      $pen = New-Object Drawing.Pen (Get-Alpha $script:C.white 95), (Px 1.5); $g.DrawEllipse($pen, $dot); $pen.Dispose()
      $nb = New-Object Drawing.SolidBrush (Get-Alpha $script:C.white 150)
      $sf = New-Object Drawing.StringFormat; $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
      $g.DrawString([string]($i + 1), $script:F.mark, $nb, $dot, $sf); $nb.Dispose()
      $tc = Get-Alpha $script:C.white 150; $tf = $script:F.step
    }
    Write-Soft $g $steps[$i][1] $tf $tc 54 ($y + 1)
  }
  Write-Soft $g '관리자 권한 없이' $script:F.small (Get-Alpha $script:C.white 185) 22 424
  Write-Soft $g '내 계정에만 설치됩니다.' $script:F.small (Get-Alpha $script:C.white 185) 22 442
}

function Draw-Head($g, [string]$title, [string]$lead) {
  Write-Text $g $title $script:F.title $script:C.ink 248 28 440 34
  Write-Text $g $lead $script:F.lead $script:C.muted 248 66 440 42
}

# 아래 단추 줄: 오른쪽부터 차례로
function Draw-Foot($g, [array]$buttons, $left = $null) {
  $br = New-Object Drawing.SolidBrush $script:C.soft
  $g.FillRectangle($br, (New-Rect 216 416 504 64)); $br.Dispose()
  $pen = New-Object Drawing.Pen $script:C.rule, (Px 1)
  $g.DrawLine($pen, (Px 216), (Px 416), (Px 720), (Px 416)); $pen.Dispose()
  $x = 720 - 18
  for ($i = $buttons.Count - 1; $i -ge 0; $i--) {
    $b = $buttons[$i]
    $x -= 86
    Draw-Button $g $b[0] $b[1] $x 430 86 $b[2] $b[3]
    $x -= 8
  }
  if ($left) { Draw-Button $g $left[0] $left[1] 228 430 116 'ghost' $true }
  if ($script:W.Notice) { Write-Text $g $script:W.Notice $script:F.small $script:C.warn 232 440 300 20 }
}

$AiChoices = @(
  @{ Id = 'gpt'; Label = 'ChatGPT'; Mark = 'GPT'; Color = '10A37F' },
  @{ Id = 'claude'; Label = 'Claude'; Mark = 'C'; Color = 'C96442' },
  @{ Id = 'google'; Label = 'Gemini(구글)'; Mark = 'G'; Color = '5A7BE0' })
function Get-AiLabel([string]$id) { foreach ($c in $AiChoices) { if ($c.Id -eq $id) { return $c.Label } }; return '' }

function Draw-Card($g, [double]$y, [string]$n, [string]$title, [string]$text) {
  $r = New-Rect 248 $y 440 62
  $path = New-Round $r 11
  $br = New-Object Drawing.SolidBrush $script:C.white; $g.FillPath($br, $path); $br.Dispose()
  $pen = New-Object Drawing.Pen $script:C.line, (Px 1); $g.DrawPath($pen, $path); $pen.Dispose(); $path.Dispose()
  $dot = New-Rect 264 ($y + 18) 26 26
  $br = New-Object Drawing.SolidBrush $script:C.tealSoft; $g.FillEllipse($br, $dot); $br.Dispose()
  Write-Text $g $n $script:F.mark $script:C.teal 264 ($y + 18) 26 26 'middle'
  Write-Text $g $title $script:F.bodyB $script:C.ink 304 ($y + 11) 370 20
  Write-Text $g $text $script:F.small $script:C.muted 304 ($y + 33) 370 20
}

function Draw-Start($g) {
  Draw-Head $g '학생부 작업실을 설치합니다' '세부능력 및 특기사항, 행동특성 및 종합의견을 이 컴퓨터에서 씁니다.'
  Draw-Card $g 116 '1' '전용 앱 창으로 실행' '주소창이나 탭 없는 창에서 바로 열립니다.'
  Draw-Card $g 188 '2' '개인정보 보호 기본 적용' '학생 이름과 학번을 가린 뒤 AI에 전달합니다.'
  Draw-Card $g 260 '3' '구독 중인 AI와 바로 연결' 'ChatGPT, Claude, Gemini(구글) 중 하나를 골라 씁니다.'
  Write-Text $g '전에 쓰던 작업과 설정은 그대로 남습니다.' $script:F.small $script:C.muted 248 340 440 20
  Draw-Foot $g @(@('back', '뒤로', 'normal', $false), @('next', '다음', 'primary', $true), @('cancel', '취소', 'normal', $true))
}

function Draw-Ai($g) {
  Draw-Head $g '구독 중인 AI를 선택해 주세요' '고른 AI로 글을 씁니다. 나중에 「설정」에서 바꿀 수 있습니다.'
  $y = 112
  foreach ($c in $AiChoices) {
    $r = New-Rect 248 $y 440 52
    $on = $script:W.Ai -eq $c.Id
    $hover = $script:W.Hover -eq "pick:$($c.Id)"
    $path = New-Round $r 11
    if ($on) {
      $br = New-Object Drawing.Drawing2D.LinearGradientBrush $r, $script:C.tealSoft, $script:C.white, 0
      $g.FillPath($br, $path); $br.Dispose()
    } else {
      $br = New-Object Drawing.SolidBrush $(if ($hover) { $script:C.soft } else { $script:C.white }); $g.FillPath($br, $path); $br.Dispose()
    }
    $pen = New-Object Drawing.Pen $(if ($on) { $script:C.teal } elseif ($hover) { $script:C.lineStrong } else { $script:C.line }), (Px $(if ($on) { 2 } else { 1.2 }))
    $g.DrawPath($pen, $path); $pen.Dispose(); $path.Dispose()
    $m = New-Rect 262 ($y + 10) 32 32
    $mp = New-Round $m 8
    $br = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb([Convert]::ToInt32($c.Color.Substring(0, 2), 16), [Convert]::ToInt32($c.Color.Substring(2, 2), 16), [Convert]::ToInt32($c.Color.Substring(4, 2), 16)))
    $g.FillPath($br, $mp); $br.Dispose(); $mp.Dispose()
    Write-Text $g $c.Mark $script:F.mark $script:C.white 262 ($y + 10) 32 32 'middle'
    Write-Text $g $c.Label $script:F.bodyB $script:C.ink 308 ($y + 15) 300 22
    $rd = New-Rect 656 ($y + 16) 20 20
    $pen = New-Object Drawing.Pen $(if ($on) { $script:C.teal } else { $script:C.lineStrong }), (Px 2); $g.DrawEllipse($pen, $rd); $pen.Dispose()
    if ($on) { $br = New-Object Drawing.SolidBrush $script:C.teal; $g.FillEllipse($br, (New-Rect 661 ($y + 21) 10 10)); $br.Dispose() }
    Add-Hit "pick:$($c.Id)" $r $true
    $y += 62
  }
  $pen = New-Object Drawing.Pen $script:C.warn, (Px 1.4); $g.DrawEllipse($pen, (New-Rect 249 302 14 14)); $pen.Dispose()
  Write-Text $g 'i' $script:F.mark $script:C.warn 249 302 14 14 'middle'
  Write-Text $g 'Claude는 유료 요금제(Pro 이상)에 가입한 계정이어야 쓸 수 있습니다.' $script:F.small $script:C.muted 270 300 418 36
  Draw-Foot $g @(@('back', '뒤로', 'normal', $true), @('install', '설치', 'primary', [bool]$script:W.Ai), @('cancel', '취소', 'normal', $true)) @('later', '나중에 고르기')
}

# 설치 단계 목록(실제로 하는 차례)
function Get-Tasks {
  $list = @(@('app', '학생부 작업실 받기', ''), @('node', '실행 도구 준비', ''), @('link', '바탕화면 아이콘 만들기', ''))
  if ($script:W.Ai -and $script:W.Ai -ne 'none') { $list += , @('ai', "$(Get-AiLabel $script:W.Ai) 설치", '몇 분 걸릴 수 있습니다') }
  return , $list
}

function Draw-Run($g) {
  Draw-Head $g '설치하는 중입니다' '창을 닫지 말고 잠시 기다려 주세요.'
  $bar = New-Rect 248 120 440 8
  $bp = New-Round $bar 4
  $br = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(227, 234, 233)); $g.FillPath($br, $bp); $br.Dispose(); $bp.Dispose()
  $w = [Math]::Max(8, 440 * $script:W.Pct / 100)
  $fill = New-Rect 248 120 $w 8
  $fp = New-Round $fill 4
  $gb = New-Object Drawing.Drawing2D.LinearGradientBrush (New-Rect 248 120 440 8), $script:C.tealLight, $script:C.brass, 0
  $blend = New-Object Drawing.Drawing2D.ColorBlend 3
  $blend.Colors = [Drawing.Color[]]@($script:C.tealLight, [Drawing.Color]::FromArgb(44, 138, 143), $script:C.brass)
  $blend.Positions = [single[]]@(0, 0.6, 1)
  $gb.InterpolationColors = $blend
  $g.FillPath($gb, $fp); $gb.Dispose(); $fp.Dispose()
  $tasks = Get-Tasks
  $nowText = @{ app = '학생부 작업실 받는 중'; node = '실행 도구 준비하는 중'; link = '바탕화면 아이콘 만드는 중'; ai = "$(Get-AiLabel $script:W.Ai) 설치하는 중" }[$script:W.Step]
  Write-Text $g $nowText $script:F.small $script:C.muted 248 136 340 20
  Write-Text $g ("{0}%" -f [int]$script:W.Pct) $script:F.small $script:C.muted 588 136 100 20 'right'
  $order = @($tasks | ForEach-Object { $_[0] })
  $at = [Array]::IndexOf($order, $script:W.Step)
  $y = 176
  for ($i = 0; $i -lt $tasks.Count; $i++) {
    $t = $tasks[$i]
    if ($i -lt $at) {
      Draw-Check $g $script:C.ok 258 ($y + 10) 16 2.2
      Write-Text $g $t[1] $script:F.body $script:C.ink2 280 ($y + 1) 260 22
    }
    elseif ($i -eq $at) {
      $pen = New-Object Drawing.Pen $script:C.tealSoft, (Px 2.2); $g.DrawEllipse($pen, (New-Rect 250 ($y + 2) 16 16)); $pen.Dispose()
      $pen = New-Object Drawing.Pen $script:C.teal, (Px 2.2); $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
      $g.DrawArc($pen, (New-Rect 250 ($y + 2) 16 16), ($script:W.Spin * 24) % 360, 100); $pen.Dispose()
      Write-Text $g $t[1] $script:F.bodyB $script:C.ink 280 ($y + 1) 260 22
      if ($t[2]) { Write-Text $g $t[2] $script:F.small $script:C.muted 488 ($y + 2) 200 20 'right' }
    }
    else {
      $pen = New-Object Drawing.Pen $script:C.lineStrong, (Px 1.4); $g.DrawEllipse($pen, (New-Rect 251 ($y + 3) 14 14)); $pen.Dispose()
      Write-Text $g $t[1] $script:F.body $script:C.muted 280 ($y + 1) 260 22
    }
    $y += 34
  }
  Draw-Foot $g @(@('back', '뒤로', 'normal', $false), @('next', '다음', 'primary', $false), @('cancel', '취소', 'normal', $false))
}

function Draw-Done($g) {
  Draw-Head $g '설치를 마쳤습니다' '바탕화면에 「학생부 작업실」 아이콘을 만들었습니다.'
  $sh = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(40, 14, 59, 64))
  $g.FillEllipse($sh, (New-Rect 434 208 68 12)); $sh.Dispose()
  $g.DrawImage($script:Mark, (New-Rect 426 120 84 84))
  $ck = New-Rect 490 184 30 30
  $br = New-Object Drawing.SolidBrush $script:C.white; $g.FillEllipse($br, $ck); $br.Dispose()
  $pen = New-Object Drawing.Pen $script:C.line, (Px 1); $g.DrawEllipse($pen, $ck); $pen.Dispose()
  Draw-Check $g $script:C.ok 505 199 18 2.4
  $label = Get-AiLabel $script:W.Ai
  $lines = @()
  if ($script:W.AiState -eq 'failed') {
    Write-Text $g "$label 프로그램을 설치하지 못했습니다.`n학생부 작업실 「설정」에서 다른 AI를 고르거나,`n나중에 한 번 더 해 주세요." $script:F.body $script:C.warn 248 236 440 72 'center'
  }
  elseif ($script:W.LoginState -eq 'ok') { Write-Text $g "$label 로그인이 확인되었습니다.`n학생부 작업실에서 바로 쓸 수 있습니다." $script:F.body $script:C.ink2 248 236 440 64 'center' }
  elseif ($script:W.LoginState -eq 'pending') { Write-Text $g "$label 로그인이 아직 확인되지 않았습니다.`n로그인한 뒤 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요." $script:F.body $script:C.ink2 248 236 440 64 'center' }
  elseif ($script:W.LoginState -eq 'waiting') { Write-Text $g "$label 로그인 창이 열렸습니다.`n로그인하고 「허용」을 눌러 주세요." $script:F.body $script:C.ink2 248 236 440 64 'center' }
  elseif ($script:W.Login) { Write-Text $g "$label 로그인 창이 열리면`n로그인하고 「허용」을 눌러 주세요." $script:F.body $script:C.ink2 268 236 400 64 'center' }
  elseif ($script:W.AiState -eq 'found') { Write-Text $g "이 컴퓨터에 있는 $label 프로그램을 그대로 씁니다." $script:F.body $script:C.ink2 268 236 400 64 'center' }
  else { Write-Text $g '쓸 AI는 학생부 작업실 「설정」에서 고를 수 있습니다.' $script:F.body $script:C.ink2 268 236 400 64 'center' }
  Draw-Foot $g @(@('open', '지금 열기', 'primary', $true), @('close', '닫기', 'normal', $true))
}

function Draw-Fail($g) {
  if ($script:W.Page -eq 'stop') {
    Draw-Head $g '이 컴퓨터에서는 설치할 수 없습니다' ''
    # 글자 단위로 끊기지 않게 문장마다 줄을 바꿈
    Write-Text $g ($script:W.Error -replace '\. ', ".`n") $script:F.body $script:C.ink2 248 70 440 120
    Draw-Foot $g @(, @('close', '닫기', 'normal', $true))
    return
  }
  Draw-Head $g '설치하지 못했습니다' "인터넷이 되는지 보고 한 번 더 해 주세요.`n전에 하던 작업은 그대로 있습니다."
  if ($script:W.Error) {
    $r = New-Rect 248 120 440 88
    $p = New-Round $r 10
    $br = New-Object Drawing.SolidBrush $script:C.dangerSoft; $g.FillPath($br, $p); $br.Dispose()
    $pen = New-Object Drawing.Pen ([Drawing.Color]::FromArgb(243, 201, 196)), (Px 1); $g.DrawPath($pen, $p); $pen.Dispose(); $p.Dispose()
    Write-Text $g '자세한 내용' $script:F.bodyB $script:C.danger 264 132 400 20
    Write-Text $g ($script:W.Error -replace '\. ', ".`n") $script:F.small $script:C.ink2 264 156 410 48
  }
  Draw-Foot $g @(@('retry', '다시 하기', 'primary', $true), @('close', '닫기', 'normal', $true))
}

function Draw-Wizard($g) {
  $g.SmoothingMode = 'AntiAlias'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.PixelOffsetMode = 'HighQuality'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.Clear($script:C.white)
  $script:W.Hits.Clear()
  Draw-Side $g
  switch ($script:W.Page) {
    'start' { Draw-Start $g }
    'ai' { Draw-Ai $g }
    'run' { Draw-Run $g }
    'done' { Draw-Done $g }
    default { Draw-Fail $g }
  }
}

# 창 없는 파워셸로 이 파일을 다시 돌려 설치함. 단계는 상태 파일로 받음
function Start-Install {
  $script:W.Page = 'run'; $script:W.Pct = 2; $script:W.Step = 'app'; $script:W.Notice = ''; $script:W.Error = ''
  $script:W.AiState = ''; $script:W.Login = $false; $script:W.LoginState = ''
  $script:W.StatusPath = Join-Path ([IO.Path]::GetTempPath()) ('seteuk-status-' + [Guid]::NewGuid().ToString('N').Substring(0, 8) + '.json')
  $q = { param($s) '"' + ([string]$s).Replace('"', '\"') + '"' }
  $pick = if ($script:W.Ai) { $script:W.Ai } else { 'none' }
  $argv = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', (& $q $PSCommandPath), '-Ai', $pick, '-StatusFile', (& $q $script:W.StatusPath), '-From', (& $q $From))
  if ($Desktop) { $argv += @('-Desktop', (& $q $Desktop)) }
  if ($SearchPath) { $argv += @('-SearchPath', (& $q $SearchPath)) }
  if ($TestAiInstaller) { $argv += @('-TestAiInstaller', (& $q $TestAiInstaller)) }
  if ($OwnNode) { $argv += '-OwnNode' }
  if ($Port -ne 4780) { $argv += @('-Port', [string]$Port) }
  $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  try {
    $script:W.Proc = Start-Process -FilePath $ps -ArgumentList ($argv -join ' ') -WindowStyle Hidden -PassThru
    $null = $script:W.Proc.Handle
  } catch {
    $script:W.Page = 'fail'; $script:W.Error = $_.Exception.Message
  }
}

function Read-InstallStatus {
  try { return [IO.File]::ReadAllText($script:W.StatusPath) | ConvertFrom-Json } catch { return $null }
}

# 0.12초마다: 단계를 읽고 진행 막대를 그 단계 안에서 조금씩 채움
function Step-Install {
  $script:W.Spin++
  $st = Read-InstallStatus
  if ($st -and $st.step -in 'app', 'node', 'link', 'ai') { $script:W.Step = $st.step }
  $band = @{ app = @(2, 38); node = @(40, 58); link = @(60, 68); ai = @(70, 96) }[$script:W.Step]
  if ($band) {
    if ($script:W.Pct -lt $band[0]) { $script:W.Pct = $band[0] }
    $script:W.Pct += ($band[1] - $script:W.Pct) * 0.015
  }
  $p = $script:W.Proc
  if ($p -and $p.HasExited) {
    $code = $p.ExitCode
    $st = Read-InstallStatus
    if ($st) { $script:W.Error = [string]$st.error; $script:W.AiState = [string]$st.aiState; $script:W.Login = [bool]$st.login; $script:W.LoginState = [string]$st.loginState }
    Remove-Item -LiteralPath $script:W.StatusPath -Force -ErrorAction SilentlyContinue
    $script:W.Proc = $null
    $script:W.Code = $code
    if ($code -eq 0 -or $code -eq 2) { $script:W.Pct = 100; $script:W.Page = 'done'; if ($code -eq 2) { $script:W.AiState = 'failed' } }
    elseif ($code -eq 3) { $script:W.Page = 'stop' }
    else { $script:W.Page = 'fail'; if (-not $script:W.Error) { $script:W.Error = '설치가 중간에 멈췄습니다.' } }
    return $false
  }
  return $true
}

function Open-Studio {
  $vbs = Join-Path $App 'launch.vbs'
  try {
    if ([IO.File]::Exists($vbs)) { Start-Process -FilePath (Join-Path $env:SystemRoot 'System32\wscript.exe') -ArgumentList '//nologo launch.vbs' -WorkingDirectory $App }
    elseif (Test-Path -LiteralPath $Link) { Start-Process -FilePath $Link }
  } catch { }
}

function Show-Wizard {
  New-Wizard
  $form = New-Object Windows.Forms.Form
  $form.Text = '학생부 작업실 설치'
  $form.AutoScaleMode = 'None'
  $form.ClientSize = New-Object Drawing.Size ([int](Px 720)), ([int](Px 480))
  $form.FormBorderStyle = 'FixedSingle'
  $form.MaximizeBox = $false
  $form.StartPosition = 'CenterScreen'
  $form.BackColor = $script:C.white
  $form.KeyPreview = $true
  $form.TopMost = $true
  try { $form.Icon = New-Object Drawing.Icon (New-Object IO.MemoryStream (, [Convert]::FromBase64String($WizIco))) } catch { }
  $form.GetType().GetProperty('DoubleBuffered', [Reflection.BindingFlags]'Instance, NonPublic').SetValue($form, $true, $null)
  $timer = New-Object Windows.Forms.Timer
  $timer.Interval = 120
  $script:Form = $form
  $script:Timer = $timer

  $act = {
    param([string]$a)
    $w = $script:W
    switch -Regex ($a) {
      '^next$' { if ($w.Page -eq 'start') { $w.Page = 'ai' } }
      '^back$' { if ($w.Page -eq 'ai') { $w.Page = 'start' } }
      '^pick:(.+)$' { $w.Ai = $Matches[1] }
      '^install$' { if ($w.Ai) { Start-Install; $script:Timer.Start() } }
      '^later$' { $w.Ai = 'none'; Start-Install; $script:Timer.Start() }
      '^retry$' { Start-Install; $script:Timer.Start() }
      '^(cancel|close)$' { $script:Form.Close() }
      '^open$' { Open-Studio; $script:Form.Close() }
    }
    $w.Hover = ''
    $script:Form.Invalidate()
  }
  $script:Act = $act
  $form.Add_Paint({ Draw-Wizard $_.Graphics })
  $form.Add_MouseMove({
      $hit = ''
      foreach ($h in $script:W.Hits) { if ($h.On -and $h.R.Contains([float]$_.X, [float]$_.Y)) { $hit = $h.Act } }
      $script:Form.Cursor = if ($hit) { [Windows.Forms.Cursors]::Hand } else { [Windows.Forms.Cursors]::Default }
      if ($hit -ne $script:W.Hover) { $script:W.Hover = $hit; $script:Form.Invalidate() }
    })
  $form.Add_MouseLeave({ if ($script:W.Hover) { $script:W.Hover = ''; $script:Form.Invalidate() } })
  $form.Add_MouseClick({
      foreach ($h in $script:W.Hits) { if ($h.On -and $h.R.Contains([float]$_.X, [float]$_.Y)) { & $script:Act $h.Act; return } }
    })
  $form.Add_KeyDown({
      $primary = @{ start = 'next'; ai = 'install'; done = 'open'; fail = 'retry'; stop = 'close' }[$script:W.Page]
      if ($_.KeyCode -eq 'Enter' -and $primary) { & $script:Act $primary }
      if ($_.KeyCode -eq 'Escape' -and $script:W.Page -ne 'run') { $script:Form.Close() }
    })
  $timer.Add_Tick({
      if (-not (Step-Install)) { $script:Timer.Stop() }
      $script:Form.Invalidate()
    })
  $form.Add_Shown({ $script:Form.TopMost = $false; $script:Form.Activate() })
  $form.Add_FormClosing({
      if ($script:W.Page -eq 'run') {
        $_.Cancel = $true
        $script:W.Notice = '설치가 끝날 때까지 기다려 주세요.'
        $script:Form.Invalidate()
      }
    })
  [void]$form.ShowDialog()
  $timer.Dispose()
  $form.Dispose()
  if ($script:W.Page -in 'done') { return $script:W.Code }
  if ($script:W.Page -eq 'stop') { return 3 }
  return 1
}

# 시험용: 창 없이 설치 창과 같은 길(창 없는 파워셸 + 상태 파일)로 설치하고 끝난 모습을 JSON으로 알림
function Test-WizardInstall {
  New-Wizard
  $script:W.Ai = if ($Ai) { $Ai } else { 'none' }
  Start-Install
  $seen = New-Object Collections.Generic.List[string]
  while (Step-Install) { if (-not $seen.Contains($script:W.Step)) { $seen.Add($script:W.Step) }; Start-Sleep -Milliseconds 100 }
  [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
  @{ page = $script:W.Page; code = $script:W.Code; error = $script:W.Error; aiState = $script:W.AiState; seen = @($seen) } | ConvertTo-Json -Compress
}

# 시험용: 창을 띄우지 않고 각 화면을 그림 파일로 그림
function Save-WizardShots([string]$Dir) {
  New-Wizard
  New-Item -ItemType Directory -Force $Dir | Out-Null
  $shots = @(
    @{ Name = '1-start'; Page = 'start' },
    @{ Name = '2-ai'; Page = 'ai'; Ai = 'claude' },
    @{ Name = '2-ai-empty'; Page = 'ai'; Ai = ''; Hover = 'later' },
    @{ Name = '3-run'; Page = 'run'; Ai = 'claude'; Step = 'ai'; Pct = 74; Spin = 3 },
    @{ Name = '4-done'; Page = 'done'; Ai = 'claude'; Login = $true },
    @{ Name = '4-done-aifail'; Page = 'done'; Ai = 'gpt'; AiState = 'failed' },
    @{ Name = '5-fail'; Page = 'fail'; Error = '받은 파일이 원본과 다릅니다.' },
    @{ Name = '6-stop'; Page = 'stop'; Error = '이 앱 안에서는 설치할 수 없습니다. 시작 단추에서 「PowerShell」을 열고 설치 안내 맨 아래의 한 줄을 붙여 넣어 주세요.' })
  foreach ($s in $shots) {
    foreach ($k in $s.Keys) { if ($k -ne 'Name') { $script:W[$k] = $s[$k] } }
    $bmp = New-Object Drawing.Bitmap ([int](Px 720)), ([int](Px 480))
    $g = [Drawing.Graphics]::FromImage($bmp)
    Draw-Wizard $g
    $g.Dispose()
    $bmp.Save((Join-Path $Dir "$($s.Name).png"), [Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    $script:W.Hover = ''; $script:W.AiState = ''; $script:W.Login = $false; $script:W.LoginState = ''; $script:W.Error = ''
  }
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
if ($TestSnap) { Save-WizardShots $TestSnap; exit 0 }
if ($TestChild) { Test-WizardInstall; exit 0 }
# 설치 창. 창을 띄우지 못하면(화면 없는 윈도우 등) 아래 글 방식으로 이어 합니다.
if ($Gui) {
  $code = $null
  try { $code = Show-Wizard } catch { Say "설치 창을 띄우지 못했습니다. 글로 진행합니다. $($_.Exception.Message)" }
  if ($null -ne $code) { exit $code }
}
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
  Set-Status 'app'
  Save-File $From 'version.json' (Join-Path $Work 'version.json')
  $new = [IO.File]::ReadAllText((Join-Path $Work 'version.json')) | ConvertFrom-Json
  if ($new.file -notmatch '^seteuk-studio-[\w.-]+\.zip$' -or $new.sha256 -notmatch '^[0-9a-f]{64}$') { throw '판 정보의 모양이 다릅니다.' }
  $have = ''
  try { $have = ([IO.File]::ReadAllText((Join-Path $App 'version.json')) | ConvertFrom-Json).version } catch { }
  $whole = @('server.mjs', 'index.html', 'start.cmd', 'login-window.mjs', 'studio.ico' | Where-Object { -not [IO.File]::Exists((Join-Path $App $_)) }).Count -eq 0
  # 파일이 이미 새 판이더라도 옛 판 서버가 포트에 남아 있을 수 있으므로 먼저 판을 비교해 끈다.
  $stopState = Stop-OldStudio $new.version $Port
  if ($stopState -eq 'busy') { throw '진행 중인 AI 요청이 아직 끝나지 않아 실행 중인 학생부 작업실을 종료하지 못했습니다. 작업이 끝난 뒤 다시 설치해 주세요.' }
  if ($stopState -eq 'failed') { throw '켜져 있는 옛 판 학생부 작업실 서버를 종료하지 못했습니다. 열려 있는 창을 닫은 뒤 다시 설치해 주세요.' }
  if ($have -eq $new.version -and $whole) {
    Say "학생부 작업실: 이미 새 판입니다($have)."
    if ($stopState -eq 'stopped') { Say '학생부 작업실: 남아 있던 옛 판 서버를 껐습니다. 다시 열면 새 판으로 실행됩니다.' }
  }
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
    if ($stopState -eq 'stopped') { Say '학생부 작업실: 켜져 있던 옛 판 서버를 껐습니다. 작업 자료는 브라우저에 그대로 있습니다.' }
  }

  # 2. Node(없거나 오래됐을 때만, 이 폴더 안에만)
  Set-Status 'node'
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

  # 3. 바탕화면 아이콘. 주소는 %LOCALAPPDATA%로 적어 한글 사용자 이름에서도 깨지지 않게 하고, 영문 이름으로 만든 뒤 바꿉니다.
  # launch.vbs(서버를 창 없이 켜고 앱 창을 엶)가 있으면 wscript로 그것을, 없는 앞 판이면 예전처럼 명령 창으로 start.cmd를 엽니다.
  # 둘 다 시작 폴더를 기준으로 적습니다(바로가기 인수 안의 %LOCALAPPDATA%는 풀리지 않을 수 있고, conhost는 따옴표를 바꿔 넘김).
  Set-Status 'link'
  $shell = New-Object -ComObject WScript.Shell
  $made = Join-Path $Work 'studio.lnk'
  $s = $shell.CreateShortcut($made)
  if ([IO.File]::Exists((Join-Path $App 'launch.vbs'))) {
    $s.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
    $s.Arguments = '//nologo launch.vbs'
    $s.WorkingDirectory = '%LOCALAPPDATA%\SeteukStudio\app'
  }
  else {
    $s.TargetPath = Join-Path $env:SystemRoot 'System32\conhost.exe'
    $s.Arguments = 'cmd.exe /d /c app\start.cmd'
    $s.WorkingDirectory = '%LOCALAPPDATA%\SeteukStudio'
  }
  $s.IconLocation = '%LOCALAPPDATA%\SeteukStudio\app\studio.ico,0'
  $s.Description = '학생부 작업실'
  $s.Save()
  if (-not [IO.Directory]::Exists($Desktop)) { throw '바탕화면을 찾지 못했습니다.' }
  # 앞 판 바로가기가 있으면 지우지 않고 새 이름으로 옮긴 뒤 새 내용으로 덮어씀
  if (Test-Path -LiteralPath $OldLink) { Move-Item -LiteralPath $OldLink -Destination $Link -Force }
  [IO.File]::Copy($made, $Link, $true)
  Say '바탕화면: 「학생부 작업실」 아이콘을 두었습니다.'
} catch {
  Set-Status 'error' @{ error = $_.Exception.GetBaseException().Message }
  Say "설치하지 못했습니다. $($_.Exception.GetBaseException().Message)"
  Say '인터넷이 되는지 보고 한 번 더 해 주세요. 전에 하던 작업은 그대로 있습니다.'
  exit 1
} finally {
  if (Test-Path -LiteralPath $Work) { Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue }
}
}

# 4. 고른 AI(있으면 건드리지 않음). 데스크톱 앱 안에 든 것이 있으면 그것을 쓰고, 없을 때만 공식 설치 프로그램으로 설치합니다.
if ($Ai -ne 'none') {
  Set-Status 'ai'
  $tool = @{
    gpt    = @{ Label = 'ChatGPT'; Name = 'codex'; Login = @('login'); Url = 'https://chatgpt.com/codex/install.ps1'; Dir = Join-Path $env:LOCALAPPDATA 'Programs\OpenAI\Codex\bin' }
    claude = @{ Label = 'Claude'; Name = 'claude'; Login = @('auth', 'login'); Url = 'https://claude.ai/install.ps1'; Dir = Join-Path $env:USERPROFILE '.local\bin' }
    google = @{ Label = 'Gemini(구글)'; Name = 'agy'; Login = @('login'); Url = 'https://antigravity.google/cli/install.ps1'; Dir = Join-Path $env:LOCALAPPDATA 'agy\bin' }
  }[$Ai]
  if ($Ai -eq 'google') {
    $found = Find-BestAgy @($tool.Dir)
  }
  else {
    $found = Find-Tool $tool.Name @($tool.Dir)
    if (-not $found) { $found = Find-InApp $Ai; if ($found) { Say "$($tool.Label): 이 컴퓨터의 앱 안에 든 것을 씁니다." } }
  }
  if ($found) {
    if ($Ai -eq 'google') {
      if (Test-AgyLogin $found 10) {
        Set-Status '' @{ aiState = 'found'; login = $true; loginState = 'ok' }
        Say "$($tool.Label): 이미 설치되어 있고 로그인되어 있습니다. 학생부 작업실에서 바로 쓸 수 있습니다."
      }
      else {
        Set-Status '' @{ aiState = 'found'; login = $false; loginState = 'pending' }
        Say "$($tool.Label): 이미 설치되어 있지만 아직 로그인되지 않았습니다."
        Open-Login $found $tool.Login
      }
    }
    else {
      Set-Status '' @{ aiState = 'found' }
      Say "$($tool.Label): 이미 있어 그대로 씁니다."
      if ($AiOnly) { Open-Login $found $tool.Login }
    }
  }
  else {
    Say "$($tool.Label): 공식 설치 프로그램으로 설치하는 중입니다. 몇 분 걸릴 수 있습니다."
    $env:CODEX_NON_INTERACTIVE = '1'
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    if ($TestAiInstaller) { & $ps -NoProfile -ExecutionPolicy Bypass -File $TestAiInstaller | Out-Host }
    else { & $ps -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = 'Tls12'; irm $($tool.Url) | iex" | Out-Host }
    $got = if ($Ai -eq 'google') { Find-BestAgy @($tool.Dir) } else { Find-Tool $tool.Name @($tool.Dir) }
    if ($got) {
      if ($Ai -eq 'google') {
        # 설치 직후 시간 제한을 두고 한 번 실행해 초기 업데이트가 로그인·검사 전에 끝나도록 합니다.
        $null = Invoke-Bounded $got '--version' 15
        if (Test-AgyLogin $got 10) {
          Set-Status '' @{ aiState = 'installed'; login = $true; loginState = 'ok' }
          Say "$($tool.Label): 설치했고 이미 로그인되어 있습니다. 학생부 작업실에서 바로 쓸 수 있습니다."
        }
        else {
          Set-Status '' @{ aiState = 'installed'; login = $false; loginState = 'pending' }
          Say "$($tool.Label): 설치했습니다."
          Open-Login $got $tool.Login
        }
      }
      else {
        Set-Status '' @{ aiState = 'installed' }
        Say "$($tool.Label): 설치했습니다."
        Open-Login $got $tool.Login
      }
    }
    else {
      Set-Status 'done' @{ aiState = 'failed' }
      Say "$($tool.Label): 설치하지 못했습니다. 학생부 작업실 「설정」에서 다른 AI를 고르거나, 나중에 한 번 더 해 주세요."
      exit 2
    }
  }
}
if ($AiOnly) {
  if ($Ai -eq 'google' -and $Status.loginState -ne 'ok') {
    Say '설치는 끝났지만 아직 구글 로그인이 남았습니다. 로그인 창에서 「허용」을 누른 뒤 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
  }
  else {
    Say '다 됐습니다. 학생부 작업실 「설정」에서 「다시 확인」을 눌러 주세요.'
  }
  if (-not [Console]::IsInputRedirected) { Start-Sleep -Seconds 6 }
  exit 0
}
Set-Status 'done'
Say '다 됐습니다. 바탕화면의 「학생부 작업실」을 눌러 주세요.'
exit 0
