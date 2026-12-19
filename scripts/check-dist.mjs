// 빌드 결과(dist/index.html)를 브라우저 없이 확인: 스크립트 해시가 보안 정책과 맞는지, #demo로 열었을 때 작업 표가 그려지는지
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { JSDOM, VirtualConsole } from 'jsdom';
import 'fake-indexeddb/auto';

const file = new URL('../dist/index.html', import.meta.url);
const html = fs.readFileSync(file, 'utf8');
const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
// 브라우저 HTML 파서는 스크립트 속 NUL을 U+FFFD로 바꿔 읽으므로 해시도 그 글로 계산(그래야 실제 브라우저와 같음)
const nul = (html.match(/\u0000/g) ?? []).length;
console.log('NUL 문자:', nul);
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1].replace(/\u0000/g, '\uFFFD'));
const hashes = scripts.map((s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`);
const external = [...html.matchAll(/(?:src|href)="(https?:)?\/\/[^"]+"/g)].length;
console.log('파일 크기', (html.length / 1024).toFixed(0) + 'KB', '· 인라인 스크립트', scripts.length, '· 외부 주소로 불러오는 태그', external);
console.log('보안 정책:', csp.replace(/'sha256-[^']+'/g, "'sha256-…'"));
const okHash = hashes.every((h) => csp.includes(h));
console.log('스크립트 해시가 정책과 일치:', okHash);

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', (e) => { if (!/Not implemented/.test(String(e.message))) errors.push(String(e.message).slice(0, 300)); });
vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 300)));
const dom = new JSDOM(html, {
  url: (process.argv[2] ?? 'https://seteuk.test/index.html') + '#demo',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole: vc,
  beforeParse(w) { w.indexedDB = globalThis.indexedDB; w.scrollTo = () => {};
    // jsdom에 없는 브라우저 기본 기능은 Node 것을 빌려 줌
    for (const k of ["ReadableStream", "WritableStream", "TransformStream", "TextEncoder", "TextDecoder", "fetch", "Headers", "Request", "Response", "AbortController", "structuredClone", "crypto"]) if (!(k in w)) w[k] = globalThis[k]; },
});
await new Promise((r) => setTimeout(r, 400));
const d = dom.window.document;
const rows = d.querySelectorAll('#rows [data-row]').length;
const steps = d.querySelectorAll('#steps button').length;
const connect = [...d.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((m) => m.content).find((c) => c.startsWith('connect-src')) ?? '';
console.log('#demo: 단계', steps, '· 작업 표 학생 칸', rows, '· 상세 응답 칸', d.querySelectorAll('#detail .qa > div').length);
console.log('접속 허용:', connect);
// 일괄 작성이 꺼져 있을 때는 첫 학생만 작성(가짜 응답)
const batch = d.querySelector('[data-act="batch"]');
const all = batch && !batch.closest('[hidden]') && !batch.disabled;
(all ? batch : d.querySelector('[data-act="draft"]'))?.click();
await new Promise((r) => setTimeout(r, 6000));
console.log(all ? '전체 초안 뒤:' : '개별 초안 뒤:', d.querySelector('#meta')?.textContent.trim(), '· 확인할 곳 있는 학생 칸', d.querySelectorAll('#rows .has').length);
// 모든 화면을 차례로 열어 봄
const seen = [];
for (const b of [...d.querySelectorAll('#steps button')].map((x) => x.dataset.go).concat(['settings', 'start'])) {
  (d.querySelector(`[data-go="${b}"]`))?.click();
  await new Promise((r) => setTimeout(r, 1500));
  const scr = d.querySelector('#screen > section');
  seen.push(`${scr?.dataset.screen}:${scr?.textContent.trim().length ?? 0}자`);
}
console.log('화면별 내용 길이:', seen.join(' '));
console.log('실행 오류:', errors.length ? errors : '없음');
dom.window.close();

// 접속 정책: 정적 정책에는 connect-src·default-src가 없어야 하고(있으면 게이트웨이가 막힘), 맨 앞 스크립트가 없으면 앱이 시작하지 않아야 함
const staticOk = !/connect-src|default-src/.test(csp);
const noBoot = new JSDOM(html.replace(scripts[0], ''), { url: 'https://seteuk.test/index.html#demo', runScripts: 'dangerously', virtualConsole: new VirtualConsole(),
  beforeParse(w) { w.indexedDB = globalThis.indexedDB; w.scrollTo = () => {}; for (const k of ['ReadableStream', 'TextEncoder', 'TextDecoder', 'fetch', 'Headers', 'Request', 'Response']) if (!(k in w)) w[k] = globalThis[k]; } });
await new Promise((r) => setTimeout(r, 300));
const refused = noBoot.window.document.getElementById('app').textContent;
noBoot.window.close();
console.log('정적 정책에 connect-src·default-src 없음:', staticOk, '· 접속 정책 없이 열면:', JSON.stringify(refused));
if (!staticOk || !connect.startsWith('connect-src https://api.anthropic.com') || !refused.includes('시작하지 않습니다')) process.exit(1);
if (nul || !okHash || !rows || errors.length) process.exit(1);
