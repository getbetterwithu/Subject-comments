/**
 * 앱 안에서 직접 설문 주소 QR코드를 생성·미리보기·크게 보기·PNG(1000px 이상) 저장하는 모듈.
 * 바깥 사이트로 주소를 보내지 않으며, 오류 보정은 M, 흰 바탕(#FFFFFF)·검정(#000000)·가운데 그림 없음.
 */
import qrcode from 'qrcode-generator';
import { download, esc, html, on, raw, type Safe } from '../ui';
import { runJobAction } from '../jobAction';

const QUIET_MODULES = 4;
const MIN_PNG_SIZE = 1000;

export interface QrMatrix {
  count: number;
  dark: (row: number, col: number) => boolean;
}

/** URL을 오류 보정 M 등급 QR 행렬로 변환(긴 구글 설문 주소도 수용) */
export function makeQrMatrix(url: string): QrMatrix {
  const qr = qrcode(0, 'M');
  qr.addData(url, 'Byte');
  qr.make();
  const count = qr.getModuleCount();
  return {
    count,
    dark: (r, c) => qr.isDark(r, c),
  };
}

/** 흰 바탕에 검정 모듈만 그린 인라인 SVG(다크 모드·강제 색상에서도 흰 바탕 유지) */
export function qrSvgHtml(url: string, label = '설문 QR코드'): Safe {
  const m = makeQrMatrix(url);
  const total = m.count + QUIET_MODULES * 2;
  const rects: string[] = [];
  for (let r = 0; r < m.count; r++) {
    let c = 0;
    while (c < m.count) {
      if (!m.dark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < m.count && m.dark(r, c)) c++;
      rects.push(`<rect x="${start + QUIET_MODULES}" y="${r + QUIET_MODULES}" width="${c - start}" height="1"/>`);
    }
  }
  return raw(
    `<svg class="qr-svg" viewBox="0 0 ${total} ${total}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges" style="background:#FFFFFF;color:#000000"><rect width="${total}" height="${total}" fill="#FFFFFF"/><g fill="#000000">${rects.join('')}</g></svg>`,
  );
}

/* ───── 외부 의존성 없는 순수 JS PNG 생성(가로·세로 1000px 이상, 둘레 흰 여백 포함) ───── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const MOD = 65521;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]!) % MOD;
    s2 = (s2 + s1) % MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcInput = out.subarray(4, 8 + data.length);
  writeU32BE(out, 8 + data.length, crc32(crcInput));
  return out;
}

/** 비압축 zlib stored DEFLATE 스트림으로 감싼 24비트 RGB PNG 바이트 생성 */
export function buildQrPng(url: string, minSize = MIN_PNG_SIZE): { bytes: Uint8Array; width: number; height: number } {
  const m = makeQrMatrix(url);
  const totalModules = m.count + QUIET_MODULES * 2;
  const scale = Math.max(1, Math.ceil(minSize / totalModules));
  const size = totalModules * scale;
  const rowBytes = 1 + size * 3; // filter byte(0) + RGB
  const rawPixels = new Uint8Array(rowBytes * size);

  for (let my = 0; my < totalModules; my++) {
    const r = my - QUIET_MODULES;
    const insideY = r >= 0 && r < m.count;
    const rowPattern = new Uint8Array(rowBytes);
    rowPattern[0] = 0; // None filter
    for (let mx = 0; mx < totalModules; mx++) {
      const c = mx - QUIET_MODULES;
      const isDark = insideY && c >= 0 && c < m.count && m.dark(r, c);
      const v = isDark ? 0 : 255;
      const pxStart = 1 + mx * scale * 3;
      rowPattern.fill(v, pxStart, pxStart + scale * 3);
    }
    for (let sy = 0; sy < scale; sy++) {
      rawPixels.set(rowPattern, (my * scale + sy) * rowBytes);
    }
  }

  // zlib stored DEFLATE blocks (최대 65535바이트씩 분할)
  const MAX_BLOCK = 65535;
  const numBlocks = Math.ceil(rawPixels.length / MAX_BLOCK) || 1;
  const idatData = new Uint8Array(2 + rawPixels.length + numBlocks * 5 + 4);
  let pos = 0;
  idatData[pos++] = 0x78; // CMF
  idatData[pos++] = 0x01; // FLG (no dict, fastest)
  for (let offset = 0; offset < rawPixels.length || offset === 0; offset += MAX_BLOCK) {
    const end = Math.min(rawPixels.length, offset + MAX_BLOCK);
    const len = end - offset;
    const last = end >= rawPixels.length ? 1 : 0;
    idatData[pos++] = last;
    idatData[pos++] = len & 0xff;
    idatData[pos++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    idatData[pos++] = nlen & 0xff;
    idatData[pos++] = (nlen >>> 8) & 0xff;
    if (len > 0) {
      idatData.set(rawPixels.subarray(offset, end), pos);
      pos += len;
    }
    if (end >= rawPixels.length) break;
  }
  writeU32BE(idatData, pos, adler32(rawPixels));

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, size);
  writeU32BE(ihdr, 4, size);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const cIhdr = pngChunk('IHDR', ihdr);
  const cIdat = pngChunk('IDAT', idatData);
  const cIend = pngChunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let p = 0;
  for (const part of [sig, cIhdr, cIdat, cIend]) {
    out.set(part, p);
    p += part.length;
  }
  return { bytes: out, width: size, height: size };
}

export function qrPngFileName(subject?: string, title?: string): string {
  const base = [subject?.trim(), title?.trim()].filter(Boolean).join('_').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim() || '설문';
  return `${base}_QR.png`;
}

export function saveQrPng(
  url: string,
  subject?: string,
  title?: string,
  trigger?: HTMLElement | null,
  errorSlot?: HTMLElement | null,
): void {
  void runJobAction({
    key: 'qr:save',
    trigger,
    errorSlot,
    errorText: 'QR 그림을 저장하지 못했습니다. 다시 눌러 주세요.',
    run: async () => {
      const { bytes } = buildQrPng(url, MIN_PNG_SIZE);
      download(qrPngFileName(subject, title), new Blob([bytes as BlobPart], { type: 'image/png' }));
    },
  });
}

/** 교실 화면에 크게 띄우는 QR 모달(Esc·닫기·배경 클릭으로 닫힘) */
export function openQrModal(opts: { url: string; title: string; subject?: string }): void {
  const prevFocus = document.activeElement as HTMLElement | null;
  document.querySelector('#qrModal')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'qr-modal-backdrop';
  wrap.id = 'qrModal';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'qrModalTitle');
  wrap.innerHTML = html`<div class="qr-modal">
    <div class="qr-modal-head">
      <div>
        ${opts.subject?.trim() ? html`<span class="chip ok">${opts.subject.trim()}</span>` : ''}
        <h2 class="qr-modal-title" id="qrModalTitle">${opts.title.trim() || '학생 설문 QR코드'}</h2>
      </div>
      <div class="qr-modal-acts">
        <button type="button" class="btn sm" id="qrModalSave">그림으로 저장</button>
        <button type="button" class="btn sm primary" id="qrModalClose">닫기</button>
      </div>
    </div>
    <p class="err job-action-err hide" data-job-err role="alert"></p>
    <div class="qr-modal-stage">
      <div class="qr-paper qr-paper-big">${qrSvgHtml(opts.url, `${opts.title || '설문'} QR코드`)}</div>
      <p class="qr-modal-url num">${opts.url}</p>
    </div>
  </div>`.s;

  const close = () => {
    document.removeEventListener('keydown', onKey);
    wrap.remove();
    prevFocus?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKey);
  on(wrap, 'click', '#qrModalClose', close);
  on(wrap, 'click', '#qrModalSave', (b) => saveQrPng(opts.url, opts.subject, opts.title, b, wrap.querySelector<HTMLElement>('[data-job-err]')));
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) close();
  });

  document.body.appendChild(wrap);
  wrap.querySelector<HTMLElement>('#qrModalClose')?.focus();
}
