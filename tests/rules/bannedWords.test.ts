// 소유자가 쓰지 않는 말: 바꾸는 규칙과, 레포에 다시 들어오지 않게 지키는 시험.
// 이 말은 이 시험과 src/rules/bannedWords.ts에만 적음.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BANNED_BASIS, BANNED_EXAMPLE, BANNED_NOTE, BANNED_REASON, hasBanned, plainWords } from '../../src/rules/bannedWords';
import { checkQuality } from '../../src/rules/qualityRules';
import { draftTask, runTask } from '../../src/ai';
import { polishTask } from '../../src/ai/tasks/polish';
import { CACHEABLE_PREFIX, type TaskDef } from '../../src/ai/tasks/common';
import { readTask, recoverTask, tidy, writeTask } from '../../src/ai/tasks/staged';
import { tonePairsTask } from '../../src/ai/tasks/tonePairs';
import { tonePreviewTask } from '../../src/ai/tasks/tonePreview';
import { PAST_TEMPLATES, TEMPLATES } from '../../src/forms/templates';
import { matchSurveyTemplate } from '../../src/app/screens/upload.logic';

describe('쓰지 않는 말 바꾸기', () => {
  it.each([
    ['물이 빠지는 까닭을 찾고 까닭은 적고 그 까닭으로 까닭이 됨', '물이 빠지는 이유를 찾고 이유는 적고 그 이유로 이유가 됨'],
    ['바람이 까닭이라고 봄. 까닭과 결과, 까닭으로는, 까닭도 적음', '바람이 이유라고 봄. 이유와 결과, 이유로는, 이유도 적음'],
    ['그것이 까닭이었음', '그것이 이유였음'],
    ['두 값을 견주어 차이를 찾음', '두 값을 비교하여 차이를 찾음'],
    ['견줘 적고 견줌. 견준 뒤 견주고 견주며 견줄 값을 견주는 일', '비교하여 적고 비교함. 비교한 뒤 비교하고 비교하며 비교할 값을 비교하는 일'],
    ['견주었고 견줬으며 견주기로 함', '비교했고 비교했으며 비교하기로 함'],
    // 「비교해보다」는 붙여 씀
    ['견주어 보고 견주어 봄. 견주어 보니 견줘 보며 견주어보았음', '비교해보고 비교해봄. 비교해보니 비교해보며 비교해보았음'],
    ['둘을 견주어 보고서로 제출함', '둘을 비교하여 보고서로 제출함'],
    ['둘을 견주어 보여 줌', '둘을 비교하여 보여 줌'],
    // 「~에 견주어」는 받침에 맞춰 「~와/과 비교하여」
    ['피아노에 견주어 설명함', '피아노와 비교하여 설명함'],
    ['장구의 가락에 견주어 봄', '장구의 가락과 비교해봄'],
    ['‘달’에 견주어 읽음', '‘달’과 비교하여 읽음'],
    ['실험 뒤에 견주어 봄', '실험 뒤에 비교해봄'],
  ])('%s', (from, to) => {
    expect(plainWords(from)).toBe(to);
    expect(hasBanned(from)).toBe(true);
    expect(hasBanned(plainWords(from))).toBe(false);
  });

  it.each(['의견 주고받기를 함', '의견주고', '발견 준비를 함', '참견 줄이기', '견주와 산책 규칙을 정함', '견주에게 물음', '강아지를 기르는 견주는 바쁨'])('다른 말은 그대로: %s', (s) => {
    expect(plainWords(s)).toBe(s);
    expect(hasBanned(s)).toBe(false);
  });

  it('따옴표 안의 작품 이름은 그대로', () => {
    expect(plainWords('‘별이 뜨는 까닭’을 읽고 별이 뜨는 까닭을 적음')).toBe('‘별이 뜨는 까닭’을 읽고 별이 뜨는 이유를 적음');
    expect(tidy('「별이 뜨는 까닭」을 읽고 두 글을 견주어 봄.')).toBe('‘별이 뜨는 까닭’을 읽고 두 글을 비교해봄.');
  });

  it('바꾸지 않고 남긴 따옴표 안의 말도 산출물 검사에서는 잡음', () => {
    for (const s of ['‘별이 뜨는 까닭’을 읽고 정리함.', '「두 값을 견주어 봄」이라고 발표함.', '"그 까닭을 알았다"라고 말함.']) {
      expect(hasBanned(s)).toBe(true);
      expect(hasBanned(plainWords(s))).toBe(true);
      expect(hasBanned(s, { skipQuoted: true })).toBe(false);
    }
    expect(checkQuality('‘별이 뜨는 까닭’을 읽고 내용을 정리함.').map((x) => x.id)).toContain('no-kkadak');
  });

  it('규칙이 일부러 보여 주는 글은 잡지 않고, 나쁜 예와 그 밖의 글은 잡음', () => {
    for (const own of [BANNED_NOTE, BANNED_REASON, BANNED_BASIS]) expect(hasBanned(own)).toBe(false);
    expect(hasBanned(BANNED_EXAMPLE)).toBe(true);
    expect(hasBanned(`${BANNED_NOTE} 「까닭」`)).toBe(true);
  });
});

describe('AI가 쓰는 글', () => {
  it('쓰고 고치는 지시문마다 한 줄씩만 들어감', () => {
    const count = (s: string): number => s.split(BANNED_NOTE).length - 1;
    expect(count(CACHEABLE_PREFIX)).toBe(1);
    const src = readFileSync('src/ai/tasks/staged.ts', 'utf8');
    expect(src.split('${BANNED_NOTE}').length - 1).toBe(3);
    // 앞에 붙는 공통 글이 있으면 거기서, 없으면 지시문 안에서
    for (const t of [writeTask, readTask, recoverTask]) expect(t.prefix).toBe('');
    for (const t of [draftTask, polishTask, tonePairsTask, tonePreviewTask] as { prefix?: string }[]) expect(t.prefix).toBeUndefined();
  });

  it('받은 글은 검사하기 전에 바꾸고, 인용은 그대로 둠', async () => {
    const task: TaskDef<null, { text: string }> = {
      name: 't', build: () => ({ system: '', user: '', schema: {}, effort: 'low', maxTokens: 1 }),
      clean: (o) => ({ text: plainWords(o.text) }), check: (o) => (hasBanned(o.text) ? ['남음'] : []),
    };
    const provider = { generateJSON: async () => ({ data: { text: '두 값을 견줌.' }, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, model: 'm' }) };
    expect((await runTask(provider as never, task, null)).data.text).toBe('두 값을 비교함.');
    const d = draftTask.clean!({ status: 'ok', evidencedCompetencies: [], selected: [], insufficientReason: '', compliance: [], sentences: [{ text: '까닭을 적음.', questionNos: [1], evidence: '까닭을 적었다' }] });
    expect(d.sentences[0]).toMatchObject({ text: '이유를 적음.', evidence: '까닭을 적었다' });
  });
});

describe('이미 나눠 준 설문', () => {
  it('문항 글자를 바꾸기 전 설문의 응답도 같은 과목으로 알아봄', () => {
    const t = PAST_TEMPLATES.find((x) => x.subject === '미술')!;
    const old = t.items.flatMap((it) => [it.choice!.question, it.write.question]).map((q) => q.replace(/이유를/g, '까닭을'));
    expect(old.filter((q) => q.includes('까닭')).length).toBeGreaterThan(1);
    const hit = matchSurveyTemplate(old.map((title, i) => ({ no: i + 1, title, col: i } as never)), [], null);
    expect(hit?.subject).toBe('미술');
    expect(hit?.choiceMap.size).toBe(old.length);
  });
});

describe('레포', () => {
  it('쓰지 않는 말이 다시 들어오지 않음', () => {
    const files = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n')
      .filter((f) => /\.(ts|js|mjs|cjs|json|css|html|md|txt|yml|yaml|ps1|cmd|sh)$/.test(f))
      // 공문서 원문을 옮긴 자료, 바꾸는 규칙, 이 시험, 다른 시험이 잠깐 만드는 폴더
      .filter((f) => !f.startsWith('docs/') && !f.startsWith('.skill-drift-') && f !== 'src/rules/bannedWords.ts' && f !== 'tests/rules/bannedWords.test.ts' && existsSync(f));
    expect(files.length).toBeGreaterThan(200);
    const found = files.flatMap((f) => {
      const text = readFileSync(f, 'utf8');
      if (!/까닭|견[주줘줬줌준줄줍]/.test(text)) return [];
      // 스크립트로 만드는 파일에는 규칙 파일의 글이 그대로 옮겨짐
      const s = [BANNED_NOTE, BANNED_BASIS, BANNED_EXAMPLE].reduce((x, own) => x.split(own).join(''), text);
      return s.split('\n').flatMap((l, i) => (/까닭|(?<![가-힣])견(?:줘|줬|줌|준|줄|줍|주(?!인|를|가|와|에|의))/.test(l) ? [`${f}:${i + 1}`] : []));
    });
    expect(found).toEqual([]);
  });
});
