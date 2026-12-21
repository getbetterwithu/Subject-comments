// 받은 실제 설문 파일로 하는 시험의 공통 부분. 파일은 레포에 넣지 않음.
// 자리: 환경 변수 SETEUK_REAL_DIR(있으면) → 이 컴퓨터 사용자의 내려받기 폴더(Downloads).
// 컴퓨터마다 받은 때가 달라 응답 수가 다를 수 있으므로(56명, 55명) 기대 응답 수는 숫자로 박지 않고 파일에서 읽음.
// 파일이 없으면 「건너뜀」 시험 하나를 남겨, 결과에 무엇을 왜 건너뛰었는지 보이게 함. 학생 이름은 출력하지 않음.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'vitest';
import { parseSurveyFile } from '../src/survey';

export const SCI_NAME = 'TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx';
export const BROAD_NAME = 'TalkFile_2026 2학기 방송반 활동.xlsx.xlsx';

/** 실제 설문 파일의 자리. 없으면 null */
export function realFile(name: string, env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string | null {
  const dirs = [env.SETEUK_REAL_DIR, path.join(home, 'Downloads')].filter((d): d is string => !!d && d.trim() !== '');
  for (const d of dirs) {
    const p = path.join(d, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function loadBuffer(p: string): ArrayBuffer {
  const b = fs.readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/** 파일에 든 응답 줄 수(제목 줄 아래, 비지 않은 줄). 학번·이름 판정과 따로 셈 */
export function responseRows(buf: ArrayBuffer): number {
  return parseSurveyFile(buf).rows.filter((r) => r.some((c) => String(c ?? '').trim() !== '')).length;
}

/** 파일이 없을 때 결과에 남기는 건너뜀 표시 */
export function skipNoFile(name: string): void {
  it.skip(`실제 설문 파일이 없어 건너뜀: ${name} (SETEUK_REAL_DIR 또는 내려받기 폴더)`, () => {});
}
