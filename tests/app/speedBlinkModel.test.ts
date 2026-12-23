import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BATCH_PARALLEL, DRAFT_SEATS } from '../../src/app/workLogic';
import { renderAiCards } from '../../src/app/screens/aiPicker';
import { AiChoice, fileStore } from '../../skills/seteuk-studio/scripts/backends/choice';
import { getBackendConcurrency, windowsCli, type BackendAdapter, type BackendStatus } from '../../skills/seteuk-studio/scripts/backends/types';
import { mapClaudeModel } from '../../skills/seteuk-studio/scripts/backends/claude';
import { mapCodexModel } from '../../skills/seteuk-studio/scripts/backends/codex';
import { mapAntigravityModel } from '../../skills/seteuk-studio/scripts/backends/antigravity';
import { LocalBridge, Roster, startServer } from '../../skills/seteuk-studio/scripts/serve';

function fakeAdapter(name: 'codex' | 'claude' | 'antigravity', seen: string[]): BackendAdapter {
  const status: BackendStatus = { name, installed: true, loggedIn: true, available: true };
  return {
    name,
    mapModel: (m) => (name === 'claude' ? mapClaudeModel(m) : name === 'codex' ? mapCodexModel(m) : mapAntigravityModel(m)),
    detect: async () => status,
    run: async (p) => {
      seen.push(`${name}:${p.model}`);
      return '{"ok":true}';
    },
  };
}

describe('접수38 속도 · 깜빡임 · 모델 고르기 · 경과 시간', () => {
  it('동시 처리 기본값은 3명(앱·서버 공통)', () => {
    expect(DRAFT_SEATS).toBe(3);
    expect(BATCH_PARALLEL).toBe(3);
    expect(getBackendConcurrency()).toBe(3);
  });

  it('하위 프로세스 창 숨김(agent.ts · app.ts)과 agy.exe 직접 실행(windowsCli)', () => {
    const agentSrc = readFileSync(resolve('skills/seteuk-studio/scripts/agent.ts'), 'utf8');
    expect(agentSrc).toMatch(/execFile\('claude', args, \{[^}]*windowsHide:\s*true/);
    const appSrc = readFileSync(resolve('skills/seteuk-studio/scripts/app.ts'), 'utf8');
    const spawns = [...appSrc.matchAll(/spawn\([^)]+\)/g)].map((m) => m[0]);
    expect(spawns.length).toBeGreaterThanOrEqual(2);
    for (const s of spawns) expect(s).toContain('windowsHide: true');

    if (process.platform === 'win32') {
      const tmp = mkdtempSync(join(tmpdir(), 'seteuk-agyexe-'));
      try {
        const fakeExe = join(tmp, 'agy.exe');
        writeFileSync(fakeExe, '');
        writeFileSync(join(tmp, 'agy.cmd'), '');
        const resolved = windowsCli('agy', ['--version'], { PATH: tmp });
        expect(resolved.command).toBe(fakeExe);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
  });

  it('모델 방식 기본은 빠르게(fast), 저장·재로딩 유지, 3개 백엔드 모두 가벼운/단계별 모델 매핑', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'seteuk-mode-'));
    try {
      const file = join(tmp, 'settings.json');
      const store = fileStore(file);
      store.save('codex');
      const seen: string[] = [];
      const adapters = {
        codex: fakeAdapter('codex', seen),
        claude: fakeAdapter('claude', seen),
        antigravity: fakeAdapter('antigravity', seen),
      };
      const c1 = new AiChoice({ adapters, store, openLogin: async () => {} });
      expect(c1.modelMode()).toBe('fast');
      await c1.chooseModelMode('careful');
      expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ ai: 'codex', modelMode: 'careful' });

      // 다시 켜도 선택 유지
      const c2 = new AiChoice({ adapters, store: fileStore(file), openLogin: async () => {} });
      expect(c2.modelMode()).toBe('careful');
      expect((await c2.status()).modelMode).toBe('careful');

      // fast -> 모든 단계 'light'
      const roster = new Roster();
      roster.add([{ detected: { students: [{ name: '김가나', studentId: '10101' }] } }]);
      let mode: 'fast' | 'careful' = 'fast';
      const bridge = new LocalBridge({
        adapter: () => c2.current(),
        roster,
        rosterWaitMs: 100,
        modelMode: () => mode,
      });
      const body = (model: string) => JSON.stringify({
        model,
        system: '# 작업: 쓰기',
        messages: [{ role: 'user', content: '테스트' }],
        output_config: { format: { schema: { type: 'object' } } },
      });

      seen.length = 0;
      await bridge.handle(body('write'));
      expect(seen).toEqual(['codex:light']);
      expect(mapClaudeModel('light')).toBe('claude-sonnet-5-5');
      expect(mapCodexModel('light')).toBe('gpt-6.2-sol');
      expect(mapAntigravityModel('light')).toBe('gemini-4-hydrogen-low');

      // careful -> write 단계 그대로 상위 모델 요청 전달
      seen.length = 0;
      mode = 'careful';
      await bridge.handle(body('write'));
      expect(seen).toEqual(['codex:write']);
      expect(mapClaudeModel('write')).toBe('claude-opus-5-5');
      expect(mapCodexModel('write')).toBe('gpt-6.3-astra');
      expect(mapAntigravityModel('write')).toBe('gemini-4-neon-medium');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('POST /api/model-mode가 방식 저장 및 잘못된 값 거절', async () => {
    const seen: string[] = [];
    const adapters = {
      codex: fakeAdapter('codex', seen),
      claude: fakeAdapter('claude', seen),
      antigravity: fakeAdapter('antigravity', seen),
    };
    const choice = new AiChoice({ adapters, openLogin: async () => {} });
    const roster = new Roster();
    const bridge = new LocalBridge({ adapter: () => choice.current(), roster, modelMode: () => choice.modelMode() });
    const { server, url } = await startServer('<title>학생부 작업실</title>', bridge, roster, 0, undefined, choice);
    try {
      const origin = url.slice(0, -1);
      const bad = await fetch(`${url}api/model-mode`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'turbo' }),
      });
      expect(bad.status).toBe(400);

      const ok = await fetch(`${url}api/model-mode`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'careful' }),
      });
      expect(ok.status).toBe(200);
      expect((await ok.json()) as { modelMode: string }).toMatchObject({ modelMode: 'careful' });
      expect(choice.modelMode()).toBe('careful');
    } finally {
      server.closeAllConnections?.();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  it('renderAiCards가 AI 고르기 바로 아래에 요청된 모델 방식 문구 2종을 표시', () => {
    const htmlFast = renderAiCards({
      local: true,
      chosen: 'claude',
      modelMode: 'fast',
      list: [{ id: 'claude', label: 'Claude', state: 'ready', hint: '' }],
    }).s;
    expect(htmlFast).toContain('빠르게(기본)');
    expect(htmlFast).toContain('가벼운 모델로 빨리 씁니다.');
    expect(htmlFast).toContain('꼼꼼하게');
    expect(htmlFast).toContain('상위 모델로 더 공들여 씁니다. 사용량이 더 빨리 줄어듭니다.');
    expect(htmlFast).toMatch(/data-ai-mode="fast"[^>]*checked/);

    const htmlCareful = renderAiCards({
      local: true,
      chosen: 'claude',
      modelMode: 'careful',
      list: [{ id: 'claude', label: 'Claude', state: 'ready', hint: '' }],
    }).s;
    expect(htmlCareful).toMatch(/data-ai-mode="careful"[^>]*checked/);
  });

  it('경과 시간: setPhase는 단계가 바뀌어도 시작 시각(since)을 0으로 되돌리지 않음', () => {
    const wl = readFileSync(resolve('src/app/workLogic.ts'), 'utf8');
    const m = /function setPhase[\s\S]*?\n\}/.exec(wl);
    expect(m).not.toBeNull();
    expect(m![0]).not.toContain('info.since = Date.now()');
    const workSrc = readFileSync(resolve('src/app/screens/work.ts'), 'utf8');
    expect(workSrc).toContain('학생 ${cur.done}/${cur.total}명 완료');
  });
});
