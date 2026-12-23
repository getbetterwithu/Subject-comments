/** 대장이 직접 지은 활동 이름(scripts/activity-names). 문항을 만드는 엔진이 읽기 전에 모양을 지킴 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { unitsOf } from '../../src/curriculum';
import type { Revision } from '../../src/curriculum/types';
import { templateOf } from '../../src/forms/templates';
import { hasBanned } from '../../src/rules/bannedWords';

interface Name { activity: string; competencyId: string; codes: string[]; focus: string }
interface Names { subject: string; revision: Revision; units: { unitId: string; activities: Name[] }[] }

const DIR = resolve('scripts/activity-names');
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
const flat = (s: string): string => s.replace(/\s+/g, '');

describe('활동 이름', () => {
  it('파일이 있음', () => expect(files.length).toBeGreaterThan(0));

  it.each(files)('%s', (file) => {
    const d = JSON.parse(readFileSync(resolve(DIR, file), 'utf8')) as Names;
    expect(file).toBe(`${d.revision}-${d.subject}.json`);
    const units = unitsOf(d.subject, d.revision)!.units;
    const competencies = templateOf(d.subject)!.items.map((x) => x.id);
    expect(d.units.map((u) => u.unitId)).toEqual(units.map((u) => u.id));
    const bad: string[] = [];
    d.units.forEach(({ unitId, activities }, i) => {
      const codes = units[i]!.standards.map((s) => s.code);
      const max = codes.length > 7 ? 8 : 6;
      // 성취기준이 셋 이하인 단원은 근거 없는 활동을 채우지 않도록 3개까지 둠(전수조사: 2015 음악 생활화)
      const min = codes.length <= 3 ? 3 : 4;
      if (activities.length < min || activities.length > max) bad.push(`${unitId}: 활동 ${activities.length}개(${min}~${max}개)`);
      if (new Set(activities.map((a) => flat(a.activity))).size !== activities.length) bad.push(`${unitId}: 겹치는 이름`);
      for (const a of activities) {
        const at = `${unitId} 「${a.activity}」`;
        if (a.activity !== a.activity.trim() || a.activity.length < 12 || a.activity.length > 32) bad.push(`${at}: 길이 ${a.activity.length}자`);
        if (!a.activity.endsWith('기')) bad.push(`${at}: 「-기」로 끝나지 않음`);
        if (hasBanned(a.activity)) bad.push(`${at}: 쓰지 않는 말`);
        if (!competencies.includes(a.competencyId)) bad.push(`${at}: 없는 역량 ${a.competencyId}`);
        if (!a.codes.length || a.codes.some((c) => !codes.includes(c))) bad.push(`${at}: 이 단원의 부호가 아님 ${a.codes.join(' ')}`);
        if (!['stuck', 'choice', 'change'].includes(a.focus)) bad.push(`${at}: 묻는 일 ${a.focus}`);
      }
    });
    expect(bad).toEqual([]);
  });
});
