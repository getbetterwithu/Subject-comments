/** 직접 쓴 활동 문항(src/curriculum/activities)과 그것을 만드는 검사기(scripts/activity-build.mjs) */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { type ActivityDrafts, type ActivityNames, buildActivities, draftOf, main, pickSubjects } from '../../scripts/activity-runner';
import { activityFrame } from '../../src/ai/tasks/unitQuestions';
import { unitsOf } from '../../src/curriculum';
import { type StoredBank, fillBank, loadActivityBank } from '../../src/curriculum/activities';
import { templateOf } from '../../src/forms/templates';
import { FOLDED_ID, MEMORABLE_PICK, MEMORABLE_WRITE } from '../../src/app/screens/units.logic';
import { NONE_OPTION } from '../../src/ai/tasks/unitQuestions';
import { SAMPLES } from '../../src/samples';

const DIR = resolve('src/curriculum/activities');
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];
const read = <T>(path: string): T => JSON.parse(readFileSync(resolve(path), 'utf8')) as T;

describe('활동 문항', () => {
  it('문항이 있는 과목은 이름 파일도 있음', () => expect(files.filter((f) => !existsSync(resolve('scripts/activity-names', f)))).toEqual([]));

  for (const file of files) {
    it(file, async () => {
      const bank = fillBank(read<StoredBank>(`src/curriculum/activities/${file}`), file.startsWith('2022') ? null : read<StoredBank>(`src/curriculum/activities/2022-${file.slice(5)}`));
      expect(await loadActivityBank(bank.subject, bank.revision)).toEqual(bank);
      const names = read<ActivityNames>(`scripts/activity-names/${file}`);
      expect(file).toBe(`${bank.revision}-${bank.subject}.json`);
      for (const u of names.units) expect(bank.items.filter((x) => x.unitId === u.unitId).length, u.unitId).toBeGreaterThanOrEqual(4);
      const back: ActivityDrafts = { subject: bank.subject, revision: bank.revision, items: bank.items.map(draftOf) };
      const { items, problems } = buildActivities(names, back, unitsOf(bank.subject, bank.revision)!, templateOf(bank.subject)!.items);
      expect(problems).toEqual([]);
      // 이름과 하나씩 맞고, 손으로 고친 자리가 없음
      expect(bank.items).toEqual(items);
      const draftPath = `scripts/activity-drafts/${file}`;
      const drafts: ActivityDrafts = existsSync(resolve(draftPath)) ? read<ActivityDrafts>(draftPath) : { subject: bank.subject, revision: bank.revision, items: [] };
      const fromPath = `scripts/activity-drafts/2022-${bank.subject}.json`;
      const fromDrafts = bank.revision !== '2022' && existsSync(resolve(fromPath)) ? read<ActivityDrafts>(fromPath) : undefined;
      const built = buildActivities(names, drafts, unitsOf(bank.subject, bank.revision)!, templateOf(bank.subject)!.items, fromDrafts);
      expect(built.problems).toEqual([]);
      // 문항 파일(2015 초안 또는 from으로 가져온 2022 초안)을 고치고 다시 만들지 않은 일이 없게 함
      expect(bank.items).toEqual(built.items);
    });
  }
});

describe('체험 표본', () => {
  // 접은 설문으로 다시 맞추지 않은 일이 없게 함(node scripts/make-samples.mjs)
  it.each(SAMPLES)('$subject 체험은 활동 이름 하나를 고르고 그 활동을 쓰게 함', async ({ subject, items, students }) => {
    const bank = (await loadActivityBank(subject, '2022'))!;
    expect(items, subject).toHaveLength(1);
    const it = items[0]!;
    expect(it.id).toBe(FOLDED_ID);
    expect(it.choice.question).toBe(MEMORABLE_PICK);
    expect(it.choice.multiple).toBe(false);
    expect(it.write.question).toBe(MEMORABLE_WRITE);
    expect(it.choice.options.at(-1)).toBe(NONE_OPTION);
    const names = it.choice.options.slice(0, -1);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(bank.items.some((b) => b.activity === name), name).toBe(true);
    for (const s of students) {
      expect(s).toHaveLength(2);
      const picked = s[0];
      expect(Array.isArray(picked)).toBe(true);
      expect(it.choice.options[(picked as number[])[0]!] ).toBeTruthy();
      expect(typeof s[1]).toBe('string');
    }
  });
});

describe('활동 문항 검사기', () => {
  const data = unitsOf('국어', '2022')!;
  const unitId = data.units[0]!.id;
  const names: ActivityNames = {
    subject: '국어', revision: '2022',
    units: [{ unitId, activities: [{ activity: '학급 문제의 해결 방안을 모둠 토의로 정하기', competencyId: 'korean-4', codes: ['9국01-07'], focus: 'change' }] }],
  };
  const good = {
    unitId, activity: names.units[0]!.activities[0]!.activity,
    pick: '학급 문제를 두고 모둠 토의를 할 때 내가 한 일은 무엇인가요?',
    options: ['불편한 점을 쪽지에 적어 모아 봄', '친구가 낸 방안의 비용을 셈해 봄', '반대하는 친구에게 걱정되는 점을 물어봄', '두 방안을 합쳐 새 방안을 내놓음'],
    write: '토의를 하기 전에는 어떤 방안이 가장 낫다고 보았나요? 누구의 어떤 말을 듣고 그 생각이 달라졌는지도 써 주세요.',
    example: '청소 당번을 번호대로 돌리면 된다고 생각했어요. 동아리가 있는 날은 못 한다는 말을 듣고, 요일을 골라 맡는 쪽으로 의견을 바꿨어요.',
  };
  const build = (items: ActivityDrafts['items'], n = names) => buildActivities(n, { subject: '국어', revision: '2022', items }, data, templateOf('국어')!.items);

  it('맞는 문항은 앱 자료로 만듦', () => {
    const { items, problems } = build([good]);
    expect(problems).toEqual([]);
    expect(items[0]).toMatchObject({ id: `${unitId}-a1`, unitId, activity: good.activity, codes: ['9국01-07'], focus: 'change', competency: '경청과 의견 조정' });
    const frame = activityFrame(good.activity);
    expect(items[0]!.choice.question).toBe(frame.pick);
    expect(items[0]!.choice.question).not.toBe(good.pick);
    expect(items[0]!.choice.multiple).toBe(false);
    expect(items[0]!.choice.options).toEqual([...frame.options, '해당 없음']);
    expect(items[0]!.write.question).toBe(frame.write);
    expect(items[0]!.teacherHint).toContain('실제로 한 활동');
  });

  it('빠진 활동, 모르는 활동, 두 번 쓴 문항을 알림', () => {
    expect(build([]).problems[0]!.problems).toEqual(['문항이 없음']);
    expect(build([good, { ...good, activity: '다른 활동' }]).problems[0]!.problems).toEqual(['이름 파일에 없는 활동']);
    expect(build([good, good]).problems[0]!.problems).toEqual(['같은 활동의 문항이 두 개']);
  });

  it('공통 틀은 초점이 달라도 지나고, 부호가 틀리면 알림', () => {
    const with1 = (x: object): ActivityNames => ({ ...names, units: [{ unitId, activities: [{ ...names.units[0]!.activities[0]!, ...x }] }] });
    expect(build([good], with1({ focus: 'stuck' })).problems).toEqual([]);
    expect(build([good], with1({ codes: ['9국02-01'] })).problems[0]!.problems[0]).toContain('부호');
  });

  it('활동 이름이 물음에 들어가고, 이름에 있는 낱말은 학교 밖의 일로 보지 않음', () => {
    const named = (activity: string): ActivityNames => ({ ...names, units: [{ unitId, activities: [{ ...names.units[0]!.activities[0]!, activity }] }] });
    const ask = (activity: string) => build([{ ...good, activity, pick: '이 초안 글은 쓰지 않음' }], named(activity));
    const news = ask('뉴스에 나온 학급 문제로 토의하기');
    expect(news.problems).toEqual([]);
    expect(news.items[0]!.choice.question).toContain('뉴스에 나온 학급 문제');
    expect(ask('별의 등급표로 학급 토의하기').problems).toEqual([]);
    expect(ask('3·1 운동을 같은 시기 세계의 사건과 잇기').problems).toEqual([]);
    expect(ask(good.activity).items[0]!.choice.question).toBe(activityFrame(good.activity).pick);
  });

  it('이름에 from이 있으면 2022 문항을 가져오고, 2015 초안이 있으면 먼저 씀', () => {
    const unit2 = data.units[1]!.id;
    const fromNames: ActivityNames = {
      subject: '국어', revision: '2015',
      units: [{ unitId: unit2, activities: [{ activity: good.activity, competencyId: 'korean-4', codes: ['9국01-07'], focus: 'change', from: unitId }] }],
    };
    const fromDrafts: ActivityDrafts = { subject: '국어', revision: '2022', items: [good] };
    const own: ActivityDrafts['items'][number] = {
      ...good, unitId: unit2, pick: '2015 초안에서 고쳐 쓴 모둠 토의 질문은 무엇인가요?',
    };
    const data2015 = {
      ...data, revision: '2015' as const,
      units: [data.units[0]!, { ...data.units[1]!, standards: data.units[0]!.standards }],
    };
    // 가져옴. 초안의 질문 글은 쓰지 않고 활동 이름의 공통 틀을 넣음
    const res1 = buildActivities(fromNames, { subject: '국어', revision: '2015', items: [] }, data2015, templateOf('국어')!.items, fromDrafts);
    expect(res1.problems).toEqual([]);
    expect(res1.items[0]!.choice.question).toBe(activityFrame(good.activity).pick);
    // 없을 때 걸림
    const res2 = buildActivities(fromNames, { subject: '국어', revision: '2015', items: [] }, data2015, templateOf('국어')!.items, { subject: '국어', revision: '2022', items: [] });
    expect(res2.problems[0]!.problems).toEqual(['문항이 없음']);
    // 2015 초안이 있어도 질문 글은 활동 이름의 공통 틀
    const res3 = buildActivities(fromNames, { subject: '국어', revision: '2015', items: [own] }, data2015, templateOf('국어')!.items, fromDrafts);
    expect(res3.problems).toEqual([]);
    expect(res3.items[0]!.choice.question).toBe(activityFrame(good.activity).pick);
  });

  it('같은 단원이어도 활동 이름이 다르면 공통 틀을 각각 넣음', () => {
    const second = { ...names.units[0]!.activities[0]!, activity: '교실에서 지킬 약속을 모둠 토의로 정하기' };
    const two: ActivityNames = { ...names, units: [{ unitId, activities: [...names.units[0]!.activities, second] }] };
    const { problems, items } = build([good, { ...good, activity: second.activity }], two);
    expect(problems).toEqual([]);
    expect(items[0]!.choice.question).toBe(activityFrame(good.activity).pick);
    expect(items[1]!.choice.question).toBe(activityFrame(second.activity).pick);
    expect(items[0]!.write.question).not.toBe(items[1]!.write.question);
  });
});

describe('다시 만들 과목 고르기', () => {
  it('문항 파일 없이 이름 파일만 있는 과목(2015 정보)도 다시 만듦', () => {
    const { subjects, skipped } = pickSubjects('2015', [], ['2015-국어.json'], ['2015-국어.json', '2015-정보.json', '2022-정보.json'], ['2015-국어.json', '2015-정보.json']);
    expect(subjects).toEqual(['국어', '정보']);
    expect(skipped).toEqual([]);
  });
  it('앱 자료만 있고 이름 · 문항 파일이 없는 과목은 빠진다고 알림', () => {
    expect(pickSubjects('2015', [], ['2015-국어.json'], ['2015-국어.json'], ['2015-국어.json', '2015-정보.json']).skipped).toEqual(['정보']);
  });
  it('과목을 적으면 그 과목만 봄', () => {
    expect(pickSubjects('2022', ['수학'], ['2022-국어.json'], [], ['2022-국어.json'])).toEqual({ subjects: ['수학'], skipped: [] });
  });
  it('지금 저장소에서 앱 자료가 있는 과목은 모두 다시 만듦', () => {
    const list = (d: string): string[] => (existsSync(resolve(d)) ? readdirSync(resolve(d)) : []);
    for (const rev of ['2015', '2022']) expect(pickSubjects(rev, [], list('scripts/activity-drafts'), list('scripts/activity-names'), files).skipped).toEqual([]);
  });
});

describe('다시 만들기 개정 값', () => {
  it('--revision이 2015·2022가 아니면 아무것도 쓰지 않고 바로 알리고 끝냄', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(main(['--revision', '2016'], resolve('.'))).toBe(1);
    expect(main(['--revision'], resolve('.'))).toBe(1);
    expect(err.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringContaining('2015 또는 2022만'), expect.stringContaining('2015 또는 2022만')]);
    err.mockRestore();
  });
});
