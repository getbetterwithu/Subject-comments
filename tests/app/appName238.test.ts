// 238: 앱 이름을 「학생부 작업실」로 바꾸면서 옛 이름으로 저장된 자료와 옛 바로가기를 계속 알아보는지
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_NAME } from '../../src/app/appName';
import { DEMO_SHEET, isDemoSheet } from '../../src/app/jobId';
import { copyOf } from '../../src/app/copy';

const ROOT = join(__dirname, '..', '..');
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8');

describe('238 앱 이름 학생부 작업실', () => {
  it('앱 이름과 창 제목이 새 이름', () => {
    expect(APP_NAME).toBe('학생부 작업실');
    expect(read('index.html')).toContain('<title>학생부 작업실</title>');
  });

  it('체험 작업은 새 시트 이름과 옛 시트 이름 모두 체험으로 알아봄', () => {
    expect(DEMO_SHEET).toBe('학생부 작업실 체험 응답');
    expect(isDemoSheet(DEMO_SHEET)).toBe(true);
    expect(isDemoSheet('세특 작업실 체험 응답')).toBe(true);
    expect(isDemoSheet('1학년 응답')).toBe(false);
    expect(isDemoSheet(undefined)).toBe(false);
  });

  it('이미 켜진 앞 판(옛 제목)도 같은 앱으로 알아봄', () => {
    const vc = read('skills/seteuk-studio/scripts/versionControl.ts');
    expect(vc).toContain("'<title>학생부 작업실</title>'");
    expect(vc).toContain("'<title>세특 작업실</title>'");
  });

  it('다시 설치하면 옛 바로가기를 지우지 않고 새 이름으로 옮김(윈도우·맥), 지울 때는 둘 다 지움', () => {
    const ps = read('setup/setup.ps1');
    expect(ps).toContain("$Link = Join-Path $Desktop '학생부 작업실.lnk'");
    expect(ps).toContain("$OldLink = Join-Path $Desktop '세특 작업실.lnk'");
    expect(ps).toMatch(/Move-Item -LiteralPath \$OldLink -Destination \$Link -Force[\s\S]*\[IO\.File\]::Copy\(\$made, \$Link, \$true\)/);
    expect(ps).toContain('foreach ($l in $Link, $OldLink)');
    const sh = read('setup/setup.sh');
    expect(sh).toContain('mv -f "$old_link" "$link"');
    expect(sh).toContain('rm -f "$link" "$old_link"');
  });
  it('탭 이름은 정식 명칭(「과목 세특」 줄임말 없음)', () => {
    expect(copyOf('subj').tabName).toBe('세부능력 및 특기사항');
    expect(copyOf('club').tabName).toBe('동아리활동 특기사항');
  });
});
