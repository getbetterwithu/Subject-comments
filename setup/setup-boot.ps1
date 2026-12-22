# 설치 파일(SeteukStudio-Setup.cmd)을 두 번 누르면 창 없이 도는 첫 단계: setup.ps1을 받아 설치 창을 엽니다.
# SeteukStudio-Setup.cmd는 영문만 써야 해서 이 내용을 -EncodedCommand로 담습니다(# 줄과 빈 줄은 빼고 담음).
# 이 파일을 고치면 tests/app/setupWizard.test.ts가 알려 주는 값으로 SeteukStudio-Setup.cmd를 바꿉니다.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$f = Join-Path $env:TEMP 'seteuk-setup.ps1'
try { Invoke-WebRequest 'https://getbetterwithu.github.io/Subject-comments/download/setup.ps1' -OutFile $f -UseBasicParsing }
catch {
  Add-Type -AssemblyName System.Windows.Forms
  [void][Windows.Forms.MessageBox]::Show('설치 파일을 받지 못했습니다. 인터넷이 되는지 보고 한 번 더 해 주세요.', '학생부 작업실 설치', 'OK', 'Warning')
  exit 1
}
try { & $f } finally { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
exit $LASTEXITCODE
