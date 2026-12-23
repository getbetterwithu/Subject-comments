// 접수40: 과목 기본 문항을 교육과정 원문에 기대어 다시 씀. 근거는 선생님 화면에만, 구글 설문에는 보내지 않음
import { describe, expect, it } from 'vitest';
import { LOOK_FOR, PAST_TEMPLATES, TEMPLATES, lookForOf } from '../../src/forms/templates';
import past from '../../src/forms/templates/past.json';
import past966770f from '../../src/forms/templates/past-966770f.json';
import { buildAppsScript } from '../../src/forms/appsScript';
import { buildFormRequests } from '../../src/forms/googleForm';
import { matchSurveyTemplate } from '../../src/app/screens/upload.logic';
import type { SurveyTemplate } from '../../src/forms/types';

const items = TEMPLATES.flatMap((t) => t.items.map((it) => ({ subject: t.subject, ...it })));

describe('과목 기본 문항의 공식 근거(접수40)', () => {
  it('83문항 모두 2022 교육과정 근거가 있고, 인용은 홑따옴표 안에 있음', () => {
    expect(items).toHaveLength(83);
    for (const it of items) expect([it.id, it.basis]).toEqual([it.id, expect.stringMatching(/^2022 .+ 교육과정, .+ ‘.+’$/)]);
  });

  it('역량 이름은 근거 구절의 일부(지어낸 이름이 아님). 가운뎃점만 앱의 「·」로 씀', () => {
    const flat = (s: string) => s.replace(/\s+/g, '').replace(/⋅/g, '·');
    for (const it of items) expect([it.id, flat(it.basis!.slice(it.basis!.indexOf('‘'))).includes(flat(it.competency))]).toEqual([it.id, true]);
  });

  it('질문은 하나만 물음: 「떠올려 … 써 주세요」 틀이 없고, 물음표는 하나 이하', () => {
    for (const it of items) {
      const q = it.write.question;
      expect([it.id, /떠올려/.test(q)]).toEqual([it.id, false]);
      expect([it.id, (q.replace(/「[^」]*」/g, '').match(/\?/g) ?? []).length <= 1]).toEqual([it.id, true]);
      expect([it.id, /(\?|주세요\.)$/.test(q)]).toEqual([it.id, true]);
    }
  });

  it('공격대장이 짚은 결함이 다시 들어오지 않음', () => {
    const q = (id: string) => items.find((x) => x.id === id)!.write.question;
    expect(q('pe-5')).toContain('수업 시간에');
    expect(q('techhome-6')).not.toMatch(/앞으로|다짐|써 보고 싶은/);
    expect(q('social-5')).not.toContain('그 지역');
    expect(q('art-4')).not.toContain('눈에 띈 점이 준 느낌');
    // 음악5: 질문은 연습 방법 하나만 묻고(교차 검토 반영), 곡 이름은 선생님이 바꿀 곳과 답의 예에 둠
    const music5 = items.find((x) => x.id === 'music-5')!;
    expect(q('music-5')).toContain('연습 방법');
    expect(music5.teacherHint).toContain('곡 이름');
    expect(music5.example).toMatch(/「.+」/);
  });

  it('문항 id는 그대로(활동 자료가 id로 역량을 찾음)', () => {
    const now = TEMPLATES.map((t) => [t.subject, t.items.map((x) => x.id)]);
    const before = (past966770f as SurveyTemplate[]).map((t) => [t.subject, t.items.map((x) => x.id)]);
    expect(now).toEqual(before);
  });

  it('근거는 구글 설문 요청과 앱스 스크립트에 들어가지 않음', () => {
    for (const t of TEMPLATES) {
      const quote = t.items[0]!.basis!.slice(t.items[0]!.basis!.indexOf('‘') + 1, -1);
      expect(JSON.stringify(buildFormRequests(t))).not.toContain(quote);
      expect(buildAppsScript(t)).not.toContain(quote);
    }
  });
});

describe('기본 문항의 살펴볼 점(접수44)', () => {
  it('83문항 모두 그 질문이 노리는 장면 한 줄이 있고, 자료에 없는 문항 id는 없음', () => {
    for (const it of items) expect([it.id, lookForOf(it.id).length > 0, /\n/.test(lookForOf(it.id))]).toEqual([it.id, true, false]);
    expect(Object.keys(LOOK_FOR).filter((id) => !items.some((x) => x.id === id))).toEqual([]);
  });

  it('살펴볼 점은 설문틀 JSON에 넣지 않아 만드는 스크립트가 다시 써도 남음', () => {
    for (const it of items) expect([it.id, 'lookFor' in it]).toEqual([it.id, false]);
  });

  it('살펴볼 점은 구글 설문 요청과 앱스 스크립트에 들어가지 않음', () => {
    for (const t of TEMPLATES) {
      const look = lookForOf(t.items[0]!.id);
      expect(JSON.stringify(buildFormRequests(t))).not.toContain(look);
      expect(buildAppsScript(t)).not.toContain(look);
    }
  });
});

describe('다시 쓰기 전 문항으로 받은 응답(접수40 앞)', () => {
  it('예전 고르기 틀(past.json)은 그대로 남고, 966770f 서술형 틀이 그 뒤에 더해짐', () => {
    expect(PAST_TEMPLATES).toHaveLength((past as unknown[]).length + 14);
    expect(PAST_TEMPLATES.slice(0, (past as unknown[]).length)).toEqual(past);
  });

  it('966770f 질문 글로 받은 응답도 과목을 알아봄', () => {
    for (const t of past966770f as SurveyTemplate[]) {
      const questions = t.items.map((it, i) => ({ no: i + 1, title: it.write.question }));
      expect([t.subject, matchSurveyTemplate(questions as never)?.subject]).toEqual([t.subject, t.subject]);
    }
  });
});
