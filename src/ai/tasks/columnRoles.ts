// 칸 역할 묻기(접수 2): 코드가 확신하지 못한 칸만, 칸 제목과 가린 값 몇 개를 보고 역할을 정함.
// 입력·출력 모양은 src/survey/roles.ts(buildColumnRoleQuery, applyAiColumnRoles)와 같음.
// 학생 이름·학번·이메일은 buildColumnRoleQuery가 이미 가려서 넘김. 이 작업은 받은 것만 보냄.

import { AI_COLUMN_ROLES, type ColumnRoleAnswer, type ColumnRoleQuery } from '../../survey/roles';
import { type TaskDef, obj, str } from './common';

export type ColumnRolesInput = ColumnRoleQuery;

export interface ColumnRolesOutput extends ColumnRoleAnswer {
  columns: { col: number; role: ColumnRoleAnswer['columns'][number]['role']; confidence: 'high' | 'low'; reason: string }[];
}

export const columnRolesSchema = obj({
  columns: {
    type: 'array',
    items: obj({
      col: { type: 'integer' },
      role: { type: 'string', enum: [...AI_COLUMN_ROLES] },
      confidence: { type: 'string', enum: ['high', 'low'] },
      reason: str,
    }),
  },
});

const ROLE_GUIDE = `- id: 학번(학년·반·번호를 붙인 숫자, 예: 10203, 20315)
- name: 학생 이름만
- idName: 학번과 이름이 한 칸에 함께(예: 「10203 ○○○」)
- grade: 학년만(1, 2, 3 또는 「1학년」)
- class: 반만(1~15 안팎의 숫자 또는 「3반」)
- number: 반 안의 번호만(1~40 안팎의 숫자)
- meta: 설문 도구가 붙인 칸(응답 시각, 이메일, 점수, 참여자, 제출 번호 등)
- question: 학생이 생각을 글로 쓴 서술형 문항
- choice: 정해진 보기 중에서 고르는 객관식 문항(값 종류가 적고 같은 값이 되풀이됨)
- exclude: 기록 근거로 쓰지 않는 칸(개인정보 동의, 비어 있는 칸, 선생님 메모 등)`;

export const columnRolesTask: TaskDef<ColumnRolesInput, ColumnRolesOutput> = {
  name: 'columnRoles',
  retryOnCheck: 1,
  build: (input) => {
    const cols = input.columns.map((c) => {
      const samples = c.samples.length ? c.samples.map((s) => `    - ${s}`).join('\n') : '    (값 없음)';
      return `<칸 ${c.col}> 제목: ${c.title || '(제목 없음)'}\n  코드가 본 역할: ${c.current}\n  값이 있는 줄 ${c.filled}개, 서로 다른 값 ${c.distinct}개, 평균 ${c.avgLen}자\n  값 몇 개(이름·학번·이메일은 가림):\n${samples}`;
    });
    return {
      effort: 'low',
      maxTokens: 3000,
      schema: columnRolesSchema,
      system: `# 작업: 설문 결과 표의 칸 역할 정하기

선생님이 올린 설문 결과 표에서, 코드가 확신하지 못한 칸의 역할을 정한다. 칸 제목과 가린 값 몇 개, 표 전체 칸 제목만 보고 판단한다.

## 역할
${ROLE_GUIDE}

- 묻는 칸마다 하나씩, col은 받은 번호 그대로 돌려준다. 묻지 않은 칸은 쓰지 않는다.
- 제목과 값이 모두 한 역할을 가리키면 confidence를 high로, 어느 한쪽만 맞거나 두 역할 사이에서 망설여지면 low로 쓴다. low인 칸은 선생님이 직접 확인한다.
- 가린 값(「○○○」, 「[이름]」 같은 표시)은 원래 이름·학번이 있던 자리라는 뜻이다.
- reason에 그렇게 본 까닭을 한 줄로 쓴다(예: 「값이 모두 1~3 사이 숫자」).`,
      user: `## 표 전체 칸 제목(순서대로)\n${input.allTitles.map((t, i) => `${i}. ${t || '(제목 없음)'}`).join('\n')}\n\n## 역할을 정할 칸(${input.columns.length}개)\n${cols.join('\n\n')}`,
    };
  },
  check: (out, input) => {
    const problems: string[] = [];
    const asked = new Set(input.columns.map((c) => c.col));
    const seen = new Map<number, number>();
    for (const c of out.columns) {
      if (!asked.has(c.col)) problems.push(`묻지 않은 칸 ${c.col}`);
      seen.set(c.col, (seen.get(c.col) ?? 0) + 1);
    }
    for (const col of asked) {
      const n = seen.get(col) ?? 0;
      if (n === 0) problems.push(`칸 ${col}의 답이 빠짐`);
      if (n > 1) problems.push(`칸 ${col}의 답이 ${n}개`);
    }
    return problems;
  },
};

/** 묻는 칸이 없으면 AI를 부르지 않음(buildColumnRoleQuery가 빈 목록을 줬을 때). */
export const needsColumnRoles = (q: ColumnRoleQuery): boolean => q.columns.length > 0;
