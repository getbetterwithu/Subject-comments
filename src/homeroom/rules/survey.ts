import type { Finding } from './types';

const RECORD_REQUEST =
  /(?:생기부|생활기록부|학생부|행동\s*특성)[^.?!\n]{0,20}?(?:써\s*(?:줄|주)|쓸|쓰일|적힐|적어\s*(?:줄|주)|들어갈|들어갔|들어가(?!지)|실릴|기재될|기재할|남길|반영)/g;

/** C08: 설문이 생기부에 들어갈 문장을 써 내게 하는지. 말만 보므로 운영 조건(교사 지도하 자기평가)은 따로 확인해야 함 */
export function checkSurveyText(text: string): Finding[] {
  return [...text.matchAll(RECORD_REQUEST)].map((m) => ({
    rule: 'C08',
    level: 'block',
    reason: '생기부에 들어갈 내용을 학생에게 쓰게 하는 말입니다. 한 일을 돌아보는 물음으로 바꿔 주세요.',
    basis: '기재요령 유의사항 5-나, 처리요령(자기평가서 활용 범위)',
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }));
}
