/** 나이스 바이트: 영문·숫자·공백·줄바꿈 1, 그 밖(한글 등) 3. \r\n은 줄바꿈 하나로 셈 */
export function niceBytes(text: string): number {
  let n = 0;
  for (const ch of text.replace(/\r\n?/g, '\n')) n += (ch.codePointAt(0) ?? 0) < 0x80 ? 1 : 3;
  return n;
}

/** 공백 포함 글자 수 */
export const charCount = (text: string): number => Array.from(text).length;

/** 여러 공백을 한 칸으로, 앞뒤 공백 없앰 */
export const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** 마침표·물음표·느낌표·줄바꿈으로 나눈 문장(소수점은 나누지 않음) */
export function splitSentences(text: string): string[] {
  return text
    .split(/(?<!\d)[.?!]+|[.?!]+(?!\d)|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 어절 목록. 앞뒤 문장부호를 뗌 */
export function words(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
}
