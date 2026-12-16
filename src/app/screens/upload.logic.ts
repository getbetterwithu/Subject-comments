/** 설문 올리기의 순수 계산 */

/** 파일 이름에서 과목명·동아리명 짐작: 「TalkFile_2026 2학기 통합과학 수업 돌아보기!.xlsx.xlsx」 → 「통합과학」 */
export function guessTitle(fileName: string): string {
  const base = fileName
    .replace(/(\.(xlsx|xls|csv))+$/i, '')
    .replace(/^TalkFile_/i, '')
    .replace(/\d{4}\s*(학년도|년)?/g, ' ')
    .replace(/[1-4]\s*학기|[1-3]\s*학년/g, ' ')
    .replace(/[!?()[\]_]/g, ' ')
    .trim();
  return base.split(/\s+/)[0] ?? '';
}
