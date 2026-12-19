// @vitest-environment node
// 빌드 결과(한 파일 index.html)의 인라인 스크립트에 NUL(U+0000)이 없어야 함: HTML 파서가 U+FFFD로 바꿔 CSP 해시가 어긋나면
// 브라우저가 스크립트를 실행하지 않아 빈 화면이 됨(접수7 배포 사고). 파서 규칙대로 바꾼 스크립트의 해시가 CSP와 같은지도 봄.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

describe('빌드 결과 NUL·CSP 해시', () => {
  it('dist/index.html에 NUL이 없고, 파서 규칙(NUL→U+FFFD)대로 본 인라인 스크립트 해시가 모두 CSP에 있음', async () => {
    const out = mkdtempSync(join(tmpdir(), 'seteuk-dist-'));
    try {
      await build({ logLevel: 'silent', build: { outDir: out, emptyOutDir: true } });
      const html = readFileSync(join(out, 'index.html'), 'utf8');
      expect(html.includes('\u0000')).toBe(false);
      const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!.replace(/\u0000/g, '�'));
      expect(scripts.length).toBeGreaterThan(1);
      for (const s of scripts) expect(csp).toContain(`'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 120_000);
});
