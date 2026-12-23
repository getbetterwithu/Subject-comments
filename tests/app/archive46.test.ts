import { it, expect, vi } from 'vitest';
import { driveResumeNote, copyDriveAddress } from '../../src/app/screens/archive';
it('탭에 맞는 이어 하기 안내', () => {
  expect(driveResumeNote('subj')).toContain('「세특 작성」');
  expect(driveResumeNote('club')).toContain('「동아리 작업실」');
  expect(driveResumeNote('club')).not.toContain('세특 작성');
});
it('복사 결과를 2초 뒤 되돌림', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  try {
    const button = document.createElement('button');
    await copyDriveAddress(button, 'https://example.invalid');
    expect(button.textContent).toBe('복사했습니다');
    await vi.advanceTimersByTimeAsync(2000);
    expect(button.textContent).toBe('주소 복사');
  } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
});
