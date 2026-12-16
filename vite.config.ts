import { createHash } from 'node:crypto';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

/**
 * 접속 허용 주소를 정하는 작은 스크립트(페이지 맨 앞에서 실행).
 * 기본 두 곳 + 사용자가 「직접 설정」에 넣은 게이트웨이 주소(저장소의 seteuk.gateways)만 허용하는
 * 보안 정책을 써 넣는다. 게이트웨이를 새로 넣으면 새로 고친 뒤부터 적용된다.
 */
const CSP_BOOT = `(function(){var a=["https://api.anthropic.com","https://generativelanguage.googleapis.com"];function r(s){try{var v=JSON.parse(s.getItem("seteuk.gateways")||"[]");for(var i=0;i<v.length;i++){if(typeof v[i]==="string"&&/^https:\\/\\/[a-z0-9.-]+(:\\d+)?$/i.test(v[i])&&a.indexOf(v[i])<0)a.push(v[i])}}catch(e){}}try{r(sessionStorage)}catch(e){}try{r(localStorage)}catch(e){}document.write('<meta http-equiv="Content-Security-Policy" content="connect-src '+a.join(" ")+'">')})();`;

const sha = (s: string): string => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;

/**
 * 빌드 결과를 index.html 한 파일로 묶는다.
 * - 스크립트·스타일을 파일 안에 넣어 file:// 로 열어도 돌아가게 함(모듈 스크립트는 file://에서 막힘)
 * - 넣은 스크립트의 해시만 허용하는 보안 정책(CSP)을 써 넣음
 */
function singleFile(): Plugin {
  return {
    name: 'seteuk-single-file',
    enforce: 'post',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        // 개발 서버에서는 모듈 스크립트·핫 리로드가 필요하므로 정책을 느슨하게
        if (ctx.server) {
          return html
            .replace('__CSP__', "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: ws: https:")
            .replace('<script>__CSP_BOOT__</script>', '');
        }
        return html.replace('__CSP_BOOT__', CSP_BOOT);
      },
    },
    generateBundle(_opts, bundle) {
      const htmlFile = bundle['index.html'];
      if (!htmlFile || htmlFile.type !== 'asset') return;
      let html = String(htmlFile.source);
      let js = '';
      let css = '';
      for (const [name, f] of Object.entries(bundle)) {
        if (f.type === 'chunk') {
          js += f.code;
          delete bundle[name];
        } else if (name.endsWith('.css')) {
          css += String(f.source);
          delete bundle[name];
        }
      }
      js = js.replace(/<\/script/gi, '<\\/script');
      html = html
        .replace(/<script type="module"[^>]*><\/script>\s*/g, '')
        .replace(/<link rel="stylesheet"[^>]*>\s*/g, '')
        .replace(/<link rel="modulepreload"[^>]*>\s*/g, '');
      html = html.replace('</head>', () => `<style>${css}</style>\n</head>`);
      html = html.replace('</body>', () => `<script>${js}</script>\n</body>`);
      const csp = [
        "default-src 'none'",
        `script-src ${sha(CSP_BOOT)} ${sha(js)}`,
        "style-src 'unsafe-inline'",
        'img-src data:',
        'connect-src https:',
        "base-uri 'none'",
        "form-action 'none'",
      ].join('; ');
      htmlFile.source = html.replace('__CSP__', () => csp);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [singleFile()],
  build: {
    target: 'es2022',
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: { format: 'iife' },
      // SDK의 Node 전용 인증 코드에 든 import.meta는 브라우저에서 쓰이지 않음
      onwarn(w, next) {
        if (w.code !== 'EMPTY_IMPORT_META') next(w);
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
