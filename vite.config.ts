import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

/**
 * 접속 허용 주소를 정하는 작은 스크립트(페이지 맨 앞에서 실행).
 * 기본 두 곳 + 사용자가 「직접 설정」에 넣은 게이트웨이 주소(저장소의 seteuk.gateways)만 허용하는
 * 보안 정책을 써 넣는다. 게이트웨이를 새로 넣으면 새로 고친 뒤부터 적용된다.
 */
const CSP_BOOT = `(function(){var a=["https://api.anthropic.com","https://generativelanguage.googleapis.com","https://sheets.googleapis.com","https://forms.googleapis.com"];function r(s){try{var v=JSON.parse(s.getItem("seteuk.gateways")||"[]");for(var i=0;i<v.length;i++){if(typeof v[i]==="string"&&/^https:\\/\\/[a-z0-9.-]+(:\\d+)?$/i.test(v[i])&&a.indexOf(v[i])<0)a.push(v[i])}}catch(e){}}try{r(sessionStorage)}catch(e){}try{r(localStorage)}catch(e){}var m=document.createElement("meta");m.httpEquiv="Content-Security-Policy";m.content="connect-src "+a.join(" ");document.head.appendChild(m)})();`;

/**
 * 탭 아이콘: index.html의 <link rel="icon"|"apple-touch-icon" href="./src/app/icons/…png">를 data: 주소로 바꿔 넣는다.
 * 빌드 결과는 한 파일이고 보안 정책이 그림을 data:로만 허용하므로(img-src data:), 따로 둔 그림 파일은 막힌다.
 */
export function inlineIcons(html: string, root: string): string {
  return html.replace(/(<link rel="(?:icon|apple-touch-icon)"[^>]*?href=")\.\/(src\/app\/icons\/[\w.-]+\.png)(")/g, (_m, a: string, path: string, b: string) =>
    `${a}data:image/png;base64,${readFileSync(join(root, path)).toString('base64')}${b}`,
  );
}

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
      handler(html0, ctx) {
        const html = inlineIcons(html0, dirname(ctx.filename));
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
      // NUL(U+0000)이 스크립트에 그대로 있으면 HTML 파서가 U+FFFD로 바꿔 해시가 어긋나고 브라우저가 실행하지 않음:
      // 문자열·정규식 안에서 뜻이 같은 이스케이프로 바꾸고, 그래도 남으면 빌드를 멈춤
      js = js.replace(/\u0000/g, '\\x00');
      if (js.includes('\u0000') || css.includes('\u0000')) throw new Error('묶은 스크립트·스타일에 NUL 문자가 남아 있음');
      html = html
        .replace(/<script type="module"[^>]*><\/script>\s*/g, '')
        .replace(/<link rel="stylesheet"[^>]*>\s*/g, '')
        .replace(/<link rel="modulepreload"[^>]*>\s*/g, '');
      html = html.replace('</head>', () => `<style>${css}</style>\n</head>`);
      html = html.replace('</body>', () => `<script>${js}</script>\n</body>`);
      // 접속처(connect-src)는 여기 넣지 않는다: 정책이 둘이면 둘 다 통과해야 해서, 여기에 기본 두 주소만 적으면
      // 사용자가 넣은 게이트웨이가 막힌다. 접속처는 맨 앞 스크립트가 쓰는 정책 하나가 정하고,
      // 그 정책이 없으면 앱이 시작하지 않는다(src/app/main.ts).
      // default-src를 쓰면 connect-src가 그 값을 물려받으므로, 나머지 종류를 하나씩 적는다.
      const csp = [
        `script-src ${sha(CSP_BOOT)} ${sha(js)}`,
        "style-src 'unsafe-inline'",
        'img-src data:',
        "font-src 'none'",
        "object-src 'none'",
        "media-src 'none'",
        "frame-src 'none'",
        "child-src 'none'",
        "worker-src 'none'",
        "manifest-src 'none'",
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
