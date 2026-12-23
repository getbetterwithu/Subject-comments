// 말투 미리보기(접수19): 결정한 말투로 쓴 짧은 글 한 편. 선생님이 「이대로」라고 하거나 말로 고침.
// 고친 말은 addToneRequest로 쌓아 toneDecision을 다시 돌림. 요청 원문은 결정에 그대로 남아 다음에 다시 결정해도 없어지지 않음.

import { plainWords } from '../../rules/bannedWords';
import { niceBytes } from '../../rules/check';
import { checkQuality } from '../../rules/qualityRules';
import { flowProblems, ungroundedTelling } from '../../rules/naturalFlow';
import { compareToneTargets, splitSentences } from '../../rules/toneMatch';
import { type SchoolInfo, type TaskDef, type WritingMode, cleanList, clubBodyProblems, curriculumScope, modeName, modeTerms, normalize, obj, schoolLabel, strArr } from './common';
import { type ToneDecision, NATURAL_FIRST, renderToneDecision, toneTargets } from './tone';

export interface TonePreviewInput {
  mode: WritingMode;
  subjectName: string;
  tone: ToneDecision;
  /** 글에 담을 사실(지어낸 학생이나 이름을 가린 응답). 없으면 과목에 맞는 흔한 활동을 지어냄 */
  material?: string[];
  /** 학교급·학년(모르면 없음). 지어낼 때 이 학교급·학년 교육과정 안에서만 고름 */
  school?: SchoolInfo;
  /** 선생님이 이 수업에 넣은 활동(가린 글). 담을 사실이 없을 때 여기서 골라 지어냄 */
  activities?: string[];
  /** 글의 길이(글자). 기본 220 */
  targetChars?: number;
}

export interface TonePreviewOutput { sentences: string[] }

export const tonePreviewSchema = obj({ sentences: strArr });

export const TONE_PREVIEW_CHARS = 220;

export const tonePreviewText = (out: TonePreviewOutput): string => out.sentences.map(normalize).filter(Boolean).join(' ');

/** 선생님이 말로 고친 것을 쌓음. 같은 말을 다시 하면 맨 뒤(가장 앞서는 자리)로 옮김 */
export function addToneRequest(requests: readonly string[] | undefined, text: string): string[] {
  const t = normalize(text);
  const prev = cleanList(requests ? [...requests] : []);
  return t ? [...prev.filter((r) => normalize(r) !== t), t] : prev;
}

export const tonePreviewTask: TaskDef<TonePreviewInput, TonePreviewOutput> = {
  name: 'tonePreview',
  clean: (o) => ({ ...o, sentences: o.sentences.map((s) => plainWords(s)) }),
  retryOnCheck: 1,
  build: (input) => {
    const mt = modeTerms(input.mode);
    const chars = input.targetChars ?? TONE_PREVIEW_CHARS;
    const material = cleanList(input.material);
    const acts = material.length ? [] : cleanList(input.activities);
    const label = schoolLabel(input.school);
    // 280: 지어낼 때 학교급·학년 교육과정 밖의 내용(중1 수학에 이차함수·판별식)이 나오지 않게 범위를 정해 줌
    const scope = input.mode === 'club' ? (label ? ` 활동은 ${label} 학생이 동아리에서 할 만한 것으로 고른다.` : '') : ` ${curriculumScope(input.school)}`;
    return {
      effort: 'medium',
      maxTokens: 6000,
      schema: tonePreviewSchema,
      system: `# 작업: 정한 말투로 쓴 ${mt.record} 미리보기

선생님이 정한 말투가 실제 글에서 어떻게 읽히는지 볼 수 있게, 한 학생의 ${modeName(input.mode, input.subjectName, input.school)}을 짧게 쓴다.

- 공통 작성 규칙 > 선생님이 말로 고친 것 > 자연스러운 우리말 > 정한 규칙 > 가볍게 따를 것 순으로 따른다. 본보기 문장의 소재는 가져오지 않는다.
- 「정하지 않은 것」은 한쪽으로 몰지 않는다.
- 읽는 사람이 이 선생님의 말투를 느낄 수 있게, 정한 규칙마다 담을 사실에 잘 맞는 자리를 골라 한 번은 드러낸다. 담을 사실에 맞는 자리가 전혀 없는 규칙만 뺀다.
- 전체 ${Math.round(chars * 0.85)}~${Math.round(chars * 1.15)}자(공백 포함)로 쓴다. 문장 수는 말투에 맞춘다(이어 쓰는 말투면 적게, 나누어 쓰는 말투면 많게).
- ${material.length
    ? '「담을 사실」에 있는 것을 빠짐없이 담고, 없는 사실은 더하지 않는다. 말투가 달라져도 담는 사실은 같아야 한다. 역량을 말로 밝히는 말투여도 사실이 뒷받침하는 만큼만 쓴다.'
    : `담을 사실은 ${acts.length ? '「이 수업의 활동」 가운데 두 가지를 골라' : `${mt.scene}에서 흔히 볼 수 있는 활동 두 가지로`} 지어낸다. 누구나 알아볼 수 있는 평범한 활동으로 하고 교과 내용은 사실에 맞게 쓴다.${scope}`}
- 한 문장이 홀로 읽어도 말이 되게 쓴다. 성적과 점수, 가족, 뉴스와 유튜브는 쓰지 않는다. 「이해함」, 「알게 됨」은 그것을 알게 한 활동이 같은 문장에 있을 때만 쓰고, 「생각함」, 「느낌」으로 맺지 않는다.
- 발표나 보고서 같은 수단은 담을 사실에 있을 때만 쓰고, 문장 가운데 끼우지 않고 문장 끝을 「~을 발표함」, 「~을 보고서로 제출함」처럼 맺는다.
- sentences에 한 문장씩 차례로 넣는다.

${NATURAL_FIRST}`,
      user: [
        label ? `## 학교급과 학년\n${label}` : '',
        `## 이 선생님의 말투\n${renderToneDecision(input.tone) || '(정한 규칙 없음)'}`,
        acts.length ? `## 이 수업의 활동(선생님이 넣은 것)\n${acts.map((a) => `- ${a}`).join('\n')}` : '',
        `## 담을 사실\n${material.map((m) => `- ${m}`).join('\n') || '(없음: 지어낼 것)'}`,
      ].filter(Boolean).join('\n\n'),
    };
  },
  check: (out, input) => {
    const text = tonePreviewText(out);
    if (!text) return ['문장이 없음'];
    return input.mode === 'club' ? clubBodyProblems(text, input.subjectName) : [];
  },
  softCheck: (out, input) => {
    const text = tonePreviewText(out);
    const ss = splitSentences(text);
    const fix: string[] = [];
    const note: string[] = [];
    for (const q of checkQuality(text, { samples: input.tone.samples.map((s) => s.text) })) {
      (q.level === 'block' ? fix : note).push(`문장 ${q.sentenceNo} [${q.id}]: ${q.reason}`);
    }
    const firm = compareToneTargets(toneTargets(input.tone), ss);
    fix.push(...flowProblems(ss));
    // 지어낸 활동으로 쓰는 미리보기에는 비교할 자료가 없음
    if (cleanList(input.material).length) fix.push(...ungroundedTelling(ss, cleanList(input.material)));
    fix.push(...firm.fix);
    note.push(...firm.note, `분량 ${Array.from(text).length}자, ${niceBytes(text)}바이트`);
    return { fix, note };
  },
  retryNote: (prev) => `## 앞 응답의 문장(번호는 위 이유의 문장 번호와 같음)\n${splitSentences(tonePreviewText(prev)).map((s, i) => `${i + 1}. ${s}`).join('\n')}\n- 위 이유에 걸린 곳만 고치고 담는 사실은 바꾸지 않는다.`,
};
