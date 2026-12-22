/**
 * Windows 알림 영역(트레이) 아이콘과 기존 앱 창 앞으로 가져오기.
 * - 검은 창 없이 숨긴 PowerShell(-WindowStyle Hidden, windowsHide: true)에서 WinForms NotifyIcon으로 돈다.
 * - 메뉴: 「열기」, 구분선, 「끄기」.
 * - 임시 .ps1 파일을 남기지 않기 위해 스크립트를 표준 입력(UTF-8)으로 넘긴다.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export interface TrayOptions {
  /** setup/tray.ico 우선, 없으면 setup/studio.ico */
  iconPath: string;
  onOpen: () => void;
  onQuit: () => void;
  log?: (line: string) => void;
  tooltip?: string;
}

export interface TrayHandle {
  stop(): void;
}

const psQuote = (s: string): string => `'${s.replace(/'/g, "''")}'`;

/** tray.ico가 있으면 쓰고, 없으면 studio.ico로 대신한다. */
export function resolveTrayIcon(appDir: string, exists: (p: string) => boolean = existsSync): string {
  const tray = join(appDir, 'tray.ico');
  return exists(tray) ? tray : join(appDir, 'studio.ico');
}

/** Windows PowerShell 실행 파일 경로 */
export function powershellExe(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** 트레이 아이콘 WinForms 스크립트(단위 시험으로도 확인 가능) */
export function buildTrayScript(iconPath: string, tooltip = '학생부 작업실 (켜져 있음)'): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
    '[Windows.Forms.Application]::EnableVisualStyles()',
    `$iconPath = ${psQuote(iconPath)}`,
    '$tray = New-Object Windows.Forms.NotifyIcon',
    'if (Test-Path -LiteralPath $iconPath) { try { $tray.Icon = New-Object Drawing.Icon($iconPath) } catch { $tray.Icon = [Drawing.SystemIcons]::Application } } else { $tray.Icon = [Drawing.SystemIcons]::Application }',
    `$tray.Text = ${psQuote(tooltip.slice(0, 63))}`,
    '$menu = New-Object Windows.Forms.ContextMenuStrip',
    "$openItem = New-Object Windows.Forms.ToolStripMenuItem('열기')",
    "$sep = New-Object Windows.Forms.ToolStripSeparator",
    "$quitItem = New-Object Windows.Forms.ToolStripMenuItem('끄기')",
    "$openItem.Add_Click({ [Console]::Out.WriteLine('OPEN'); [Console]::Out.Flush() })",
    "$quitItem.Add_Click({ [Console]::Out.WriteLine('QUIT'); [Console]::Out.Flush(); $tray.Visible = $false; $tray.Dispose(); [Windows.Forms.Application]::Exit() })",
    '$tray.Add_DoubleClick({ [Console]::Out.WriteLine("OPEN"); [Console]::Out.Flush() })',
    '[void]$menu.Items.Add($openItem)',
    '[void]$menu.Items.Add($sep)',
    '[void]$menu.Items.Add($quitItem)',
    '$tray.ContextMenuStrip = $menu',
    '$tray.Visible = $true',
    '[Windows.Forms.Application]::Run()',
    '$tray.Visible = $false',
    '$tray.Dispose()',
    '',
  ].join('\n');
}

/** 기존 「학생부 작업실」(또는 앞 판 「세특 작업실」) 앱 창을 찾아 앞으로 가져온다. 찾았으면 true. */
export function buildFocusScript(): string {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    'Add-Type @"',
    'using System;',
    'using System.Text;',
    'using System.Runtime.InteropServices;',
    'public class WinFocus {',
    '  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);',
    '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);',
    '  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
    '  public static bool FocusByTitle() {',
    '    IntPtr found = IntPtr.Zero;',
    '    EnumWindows((h, l) => {',
    '      if (!IsWindowVisible(h)) return true;',
    '      int len = GetWindowTextLength(h);',
    '      if (len <= 0) return true;',
    '      var sb = new StringBuilder(len + 1);',
    '      GetWindowText(h, sb, sb.Capacity);',
    '      string t = sb.ToString();',
    '      if (t.Contains("학생부 작업실") || t.Contains("세특 작업실")) { found = h; return false; }',
    '      return true;',
    '    }, IntPtr.Zero);',
    '    if (found == IntPtr.Zero) return false;',
    '    if (IsIconic(found)) ShowWindow(found, 9);',
    '    return SetForegroundWindow(found);',
    '  }',
    '}',
    '"@',
    'if ([WinFocus]::FocusByTitle()) { Write-Output "FOCUSED" } else { Write-Output "NOT_FOUND" }',
    '',
  ].join('\n');
}

/** 이미 열린 앱 창이 있으면 앞으로 가져온다(Windows 전용). 성공 시 true, 없거나 실패하면 false. */
export function focusAppWindow(timeoutMs = 3000): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false);
  return new Promise((resolve) => {
    let out = '';
    let settled = false;
    const done = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const child = spawn(
      powershellExe(),
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      done(false);
    }, timeoutMs);
    timer.unref();
    child.stdout?.on('data', (d: Buffer) => { out += d.toString('utf8'); });
    child.once('error', () => done(false));
    child.once('close', () => done(out.includes('FOCUSED')));
    child.stdin?.end(Buffer.from(buildFocusScript(), 'utf8'));
  });
}

/** 알림 영역 아이콘을 숨긴 PowerShell로 띄운다(Windows 전용). */
export function startTray(opts: TrayOptions): TrayHandle {
  if (process.platform !== 'win32') return { stop: () => {} };
  let stopped = false;
  let child: ChildProcess | null = null;
  try {
    child = spawn(
      powershellExe(),
      ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-STA', '-Command', '-'],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
  } catch {
    opts.log?.('알림 영역 아이콘을 띄우지 못함');
    return { stop: () => {} };
  }
  let buf = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const raw of lines) {
      const cmd = raw.trim();
      if (cmd === 'OPEN') opts.onOpen();
      else if (cmd === 'QUIT') opts.onQuit();
    }
  });
  child.once('error', () => {
    if (!stopped) opts.log?.('알림 영역 아이콘 실행 실패');
  });
  child.once('exit', () => {
    child = null;
  });
  child.stdin?.end(Buffer.from(buildTrayScript(opts.iconPath, opts.tooltip), 'utf8'));

  return {
    stop(): void {
      if (stopped) return;
      stopped = true;
      if (child && child.exitCode === null) {
        try { child.kill(); } catch { /* 이미 끝남 */ }
      }
      child = null;
    },
  };
}
