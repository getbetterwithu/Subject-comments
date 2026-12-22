// 170: 학생마다 「초안 만들기」를 한꺼번에 눌러도 세 명씩 먼저 누른 차례대로 씀(첫 초안이 끝 무렵으로 밀리지 않게)
import { describe, expect, it } from 'vitest';
import { BATCH_PARALLEL, DRAFT_SEATS, Seats } from '../../src/app/workLogic';

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('학생 단위 자리', () => {
  it('자리 수만큼만 함께 돌고, 나머지는 먼저 기다린 차례로 들어감', async () => {
    const seats = new Seats(3);
    const log: string[] = [];
    const waited: number[] = [];
    const job = async (n: number, hold: Promise<void>): Promise<void> => {
      await seats.take(() => waited.push(n));
      log.push(`시작 ${n}`);
      await hold;
      log.push(`끝 ${n}`);
      seats.leave();
    };
    const gates = Array.from({ length: 5 }, () => { let open!: () => void; const p = new Promise<void>((r) => (open = r)); return { p, open }; });
    const runs = gates.map((g, i) => job(i + 1, g.p));
    await tick();
    expect(log).toEqual(['시작 1', '시작 2', '시작 3']);
    expect(waited).toEqual([4, 5]);
    expect(seats.busy).toBe(3);
    expect(seats.queued).toBe(2);
    gates[1]!.open();
    await tick();
    await tick();
    expect(log.slice(3)).toEqual(['끝 2', '시작 4']);
    for (const g of gates) g.open();
    await Promise.all(runs);
    expect(log.filter((x) => x.startsWith('시작'))).toEqual(['시작 1', '시작 2', '시작 3', '시작 4', '시작 5']);
    expect(seats.busy).toBe(0);
  });
  it('전체 초안의 동시 인원과 자리 수가 같음(전체 초안끼리는 기다리지 않음)', () => {
    expect(BATCH_PARALLEL).toBe(DRAFT_SEATS);
  });
});
