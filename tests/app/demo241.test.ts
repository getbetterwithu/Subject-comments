/** 241: 세특 목록 밖 과목(예: 철학)도 공통 샘플로 체험함 */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { COMMON_DEMO_SUBJECT, demoSubjectFor } from '../../src/app/jobAction';
import { demoSubjects } from '../../src/app/jobs';

describe('체험 과목', () => {
  it('체험 자료가 있는 과목은 그대로, 없는 과목은 공통 샘플', () => {
    expect(demoSubjects()).toContain(COMMON_DEMO_SUBJECT);
    expect(demoSubjectFor('과학')).toBe('과학');
    expect(demoSubjectFor('철학')).toBe(COMMON_DEMO_SUBJECT);
    expect(demoSubjectFor('')).toBe(COMMON_DEMO_SUBJECT);
  });
});
