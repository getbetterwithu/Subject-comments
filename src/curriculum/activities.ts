// 단원마다 선생님이 고를 「주요 활동」과, 고른 활동을 묻는 문항 하나씩. 필요한 과목만 읽음
import type { BankItem } from './bank';
import type { Revision } from './types';

/** 활동 하나 = 학생에게 물을 문항 하나 */
export interface ActivityItem extends BankItem {
  /** 선생님 화면에 보이는 활동 이름. 「두 요금제를 일차함수 그래프로 비교하기」처럼 수업 장면이 떠오르는 말 */
  activity: string;
}
export interface ActivityBank { subject: string; revision: Revision; items: ActivityItem[] }

/**
 * 파일에 담긴 모양. 2015 문항은 대부분 2022와 같은 글이라, from(2022 문항의 id)이 있으면 그 문항과 다른 값만 적음.
 * 앱에는 loadActivityBank가 합친 것만 나감
 */
export type StoredActivity = ActivityItem | (Pick<ActivityItem, 'id' | 'unitId' | 'codes'> & Partial<ActivityItem> & { from: string });
export interface StoredBank { subject: string; revision: Revision; items: StoredActivity[] }

/** from이 있는 문항을 2022 문항으로 채움 */
export function fillBank(bank: StoredBank, base: StoredBank | null | undefined): ActivityBank {
  const at = new Map(base?.items.map((x) => [x.id, x]));
  return {
    ...bank,
    items: bank.items.map((x) => {
      if (!('from' in x)) return x;
      const { from, ...own } = x;
      const src = at.get(from);
      if (!src) throw new Error(`2022 문항이 없습니다(${from}).`);
      return { ...src, ...own } as ActivityItem;
    }),
  };
}

const files = import.meta.glob<StoredBank>('./activities/*.json', { import: 'default' });

/** 그 과목의 활동 목록. 아직 만들지 않았으면 null */
export async function loadActivityBank(subject: string, revision: Revision): Promise<ActivityBank | null> {
  const read = async (r: Revision): Promise<StoredBank | null> => (await files[`./activities/${r}-${subject}.json`]?.()) ?? null;
  const bank = await read(revision);
  return bank && fillBank(bank, revision === '2022' ? null : await read('2022'));
}

export const activityId = (unitId: string, no: number): string => `${unitId}-a${no}`;
