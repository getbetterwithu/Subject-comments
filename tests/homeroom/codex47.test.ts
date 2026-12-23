import { describe, it, expect } from 'vitest';
import { isEmptyEvidence } from '../../src/homeroom/server/model';
describe('새 답의 기본 선택', () => {
  it('빈말만 제외하고 짧은 행동은 남김', () => {
    for (const s of ['', '없음', 'ㅇㅇ', '모름', '기억 안 남', '딱히 없음.']) expect(isEmptyEvidence(s)).toBe(true);
    for (const s of ['우유 상자 정리', '문단속 담당', '종례 후 잠김 확인함', '친구 얘기 들어 줌']) expect(isEmptyEvidence(s)).toBe(false);
  });
});
