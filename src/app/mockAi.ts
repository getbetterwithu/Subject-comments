/** 가짜 AI 응답(키 없이 화면을 돌려 보기 위한 것). 받은 응답에서 글을 골라 그럴듯하게 돌려줌 */
import type { AiTasks, AiStudent } from './ai';
import type { Competency, VirtualStudent } from '../types';
import { finalizeToneDecision, finalizeTonePairs, itemOf } from '../ai/tasks';

let delay = 900;
/** 시험에서는 0으로 */
export function setMockDelay(ms: number): void {
  delay = ms;
}
const wait = (): Promise<void> => new Promise((r) => setTimeout(r, delay ? delay * (0.6 + Math.random() * 0.8) : 0));

const CANDS: [string, string][] = [
  ['일상과 잇는 힘', '지식정보처리'],
  ['인과관계로 생각하기', '지식정보처리'],
  ['성실함', '자기관리'],
  ['개념의 정확성', '지식정보처리'],
  ['비판적 사고', '창의적 사고'],
  ['진로와 잇기', '자기관리'],
  ['표현력', '심미적 감성'],
  ['꾸준한 성장', '자기관리'],
  ['탐구심', '지식정보처리'],
  ['협력', '협력적 소통'],
  ['빠른 두뇌 회전', '창의적 사고'],
  ['공감', '공동체'],
  ['자기주도성', '자기관리'],
  ['융합적 사고', '창의적 사고'],
  ['발표력', '협력적 소통'],
  ['질문하는 태도', '창의적 사고'],
];

function longAnswers(s: AiStudent): [number, string][] {
  return Object.entries(s.answers)
    .map(([n, a]) => [Number(n), a.trim()] as [number, string])
    .filter(([, a]) => [...a].length >= 12)
    .sort((x, y) => y[1].length - x[1].length);
}

/** 답 한 줄을 명사형 문장으로 */
function toSentence(a: string): string {
  const t = a.replace(/\s+/g, ' ').replace(/[.!?~…]+$/g, '').trim();
  return `${t}는 점을 스스로 정리함.`;
}

export const mockAi: AiTasks = {
  async keywords({ students }) {
    await wait();
    const pool = students.flatMap((s) => longAnswers(s).slice(0, 1).map(([, a]) => a));
    return CANDS.map(([name, core], i): Competency => {
      const ex = pool.length ? pool[i % pool.length]! : '';
      return { name, core, example: [...ex].slice(0, 40).join('') };
    });
  },

  async virtualStudents({ questions, students, order }) {
    await wait();
    const names = ['한지우', '서도윤', '문채아'];
    return names.map((name, k): VirtualStudent => {
      const answers: Record<number, string> = {};
      questions.forEach((q, i) => {
        const src = students.length ? students[(k * 7 + i * 3) % students.length]! : undefined;
        const a = src?.answers[q.no];
        if (a) answers[q.no] = a;
      });
      const comps = [0, 1, 2].map((j) => order[(k * 3 + j * 2) % Math.max(order.length, 1)] ?? CANDS[j]![0]);
      return { name, answers, comps: [...new Set(comps)].sort((a, b) => order.indexOf(a) - order.indexOf(b)) };
    });
  },

  async unitQuestions({ slots }) {
    await wait();
    const items = slots.map((s) => itemOf(s, `demo-unit-${s.no}`, s.activity ? {
      no: s.no,
      pick: `${s.activity} 활동에서 내가 한 일은 무엇인가요?`,
      options: ['먼저 순서를 정하고 하나씩 해 봄', '막힌 자리를 표시하고 다시 해 봄', '친구 것과 내 것을 나란히 놓고 비교함', '한 내용을 표나 그림으로 정리함'],
      write: `${s.activity} 활동에서 내가 다룬 것은 무엇이었나요? 해 보면서 막혔거나 바꾼 점과, 그 뒤에 어떻게 되었는지도 써 주세요.`,
      example: '',
    } : null));
    return { items, replaced: [], rewritten: 0 };
  },
  async sentencePair({ student, comp, rejected, base, requests }) {
    const request = requests[requests.length - 1];
    await wait();
    const src = Object.values(student.answers)
      .filter((a) => [...a].length >= 12)
      .sort((x, y) => y.length - x.length);
    // 역량마다 다른 응답에서 문장을 만들어, 확정한 문장 미리보기에 같은 문장이 되풀이되지 않게 함(가짜 AI 전용)
    const at = (student.comps ?? []).indexOf(comp);
    const k = at >= 0 ? at : [...comp].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 0);
    const pick = src.length ? src[k % src.length] : undefined;
    const seed = base ?? toSentence(pick ?? `${comp}이 드러나는 활동을 함`);
    const tails = ['정리함.', '설명함.', '파악함.', '짚어 냄.', '밝힘.', '풀어 씀.', '확인함.', '드러냄.'];
    const out: string[] = [];
    for (let i = 0; i < tails.length * 3 && out.length < 2; i++) {
      // 마지막 어절(서술어)을 통째로 떼고 새 끝맺음을 붙임(어절 중간을 자르면 「…점을 스 정리함」처럼 깨짐)
      const head = seed.replace(/\s*\S+\.$/, '').trim();
      const extra = i >= tails.length ? ` ${comp}의 면에서` : '';
      const t = `${head}${extra} ${request && i % 2 ? '간결하게 ' : ''}${tails[i % tails.length]}`;
      if (t !== seed && !rejected.includes(t) && !out.includes(t)) out.push(t);
    }
    return [out[0] ?? seed, out[1] ?? `${seed} `];
  },

  async styleGuide({ chosen, toneSamples, requests }) {
    await wait();
    const lens = chosen.map((c) => [...c].length);
    const avg = lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 60;
    return [
      '문장 끝: 명사형 어미(~함, ~음)',
      `한 문장 길이: 평균 ${avg}자 안팎`,
      '문장 짜임: 상황 → 학생의 행동 → 결과',
      toneSamples.filter((t) => t.trim()).length ? '예전 글의 연결 표현을 따름' : '',
      ...requests.map((r) => `요청: ${r}`),
    ]
      .filter(Boolean)
      .join('\n');
  },

  async tonePairs({ kind, seed }) {
    await wait();
    return finalizeTonePairs({ mode: kind === 'club' ? 'club' : 'subject', subjectName: '', seed }, null).pairs;
  },

  async toneDecide({ kind, pairs, picks, pastWritings, requests }) {
    await wait();
    return finalizeToneDecision({ mode: kind === 'club' ? 'club' : 'subject', subjectName: '', pairs, picks, pastWritings, requests }, null).decision;
  },

  async tonePreview({ tone }) {
    await wait();
    return tone.samples.slice(0, 3).map((s) => s.text).join(' ');
  },

  async draft({ student, order, targetBytes, instructions }) {
    await wait();
    const la = longAnswers(student);
    if (la.length < 2) return { enough: false, comps: [], picked: [], draft: '' };
    const names = order.length ? order : CANDS.map((c) => c[0]);
    const comps = la.slice(0, 3).map(([no, a], i) => ({
      name: names[(no + i * 5) % names.length]!,
      reason: [...a].slice(0, 30).join(''),
      questions: [no],
    }));
    const uniq = comps.filter((c, i) => comps.findIndex((x) => x.name === c.name) === i);
    uniq.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
    let draft = '';
    for (const [, a] of la) {
      const s = toSentence(a);
      if (draft && new TextEncoder().encode(draft + ' ' + s).length > targetBytes) break;
      draft = draft ? `${draft} ${s}` : s;
    }
    if (instructions.length) draft = draft.replace(/스스로 정리함\.$/, '자기 말로 풀어 설명함.');
    return { enough: true, comps: uniq, picked: uniq.slice(0, 2).map((c) => c.name), draft };
  },

  async columnRoles({ detected }) {
    // 가짜 연결에서는 코드 판별 그대로(선생님이 「확인 필요」 칸을 정함)
    return detected;
  },

  async review({ draft }) {
    await wait();
    const m = draft.match(/매우|뛰어남|탁월|최고/);
    return m ? [{ stage: 3, quote: m[0], message: '응답에 없는 정도 표현' }] : [];
  },
};
