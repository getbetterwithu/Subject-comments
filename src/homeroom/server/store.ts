import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateLegacyClass, type ClassRec } from './model';

// 학생 글은 저장소 밖, 이 컴퓨터의 사용자 폴더에만 둠. 클라우드로 맞춰지는 「문서」 폴더는 쓰지 않음.

/** 저장소 맨 위(개발할 때). 설치본(server.mjs 한 파일)에서는 쓰지 않음 */
export const REPO = (() => {
  const url = new URL('../../../', import.meta.url);
  // 화면 시험(jsdom)에서는 file: 주소가 아닐 수 있어 지금 폴더로 둠
  return url.protocol === 'file:' ? resolve(fileURLToPath(url)) : resolve('.');
})();
/** 합치기 전 종합의견 화면(옮기는 동안만 시험이 읽음. 배포본에는 넣지 않음) */
export const WEB_OLD = join(REPO, 'src', 'homeroom', 'web-old');

/** repo: 학생 자료를 두면 안 되는 프로그램 폴더(설치본은 app 폴더를 넘김) */
export function dataDir(env: NodeJS.ProcessEnv = process.env, repo: string = REPO): string {
  const base = process.platform === 'win32' ? env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local') : join(homedir(), '.local', 'share');
  const dir = env.HAENGTEUK_DATA || join(base, 'haengteuk');
  if (!isAbsolute(dir)) throw new Error('HAENGTEUK_DATA는 전체 경로로 적어야 합니다.');
  const inside = relative(repo, resolve(dir));
  if (!inside.startsWith('..') && !isAbsolute(inside)) throw new Error('학생 자료는 저장소 안에 둘 수 없습니다. HAENGTEUK_DATA를 다른 폴더로 정해 주세요.');
  return resolve(dir);
}

export class Store {
  private readonly dir: string;
  readonly classes = new Map<string, ClassRec>();
  /** 읽지 못한 파일 이름. 덮어쓰지 않고 그대로 둠 */
  readonly unreadable: string[] = [];
  /** 불러올 때 옛 30역량·13문항에서 변환되어 첫 저장 전 원본 사본이 필요한 반 */
  private readonly needsBackup = new Set<string>();

  constructor(readonly root: string) {
    this.dir = join(root, 'classes');
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    for (const f of readdirSync(this.dir).filter((x) => /^[\w-]+\.json$/.test(x))) {
      try {
        const c = JSON.parse(readFileSync(join(this.dir, f), 'utf8')) as ClassRec;
        if (c.version !== 1 || `${c.id}.json` !== f || !Array.isArray(c.students)) throw new Error('모양이 다름');
        // 쓰는 중에 꺼진 초안
        for (const s of c.students) {
          if (s.draft?.status === 'writing') s.draft = { ...s.draft, status: 'error', message: '초안을 쓰는 중에 프로그램이 꺼졌습니다. 다시 만들어 주세요.' };
        }
        const migrated = migrateLegacyClass(c);
        if (migrated !== c) this.needsBackup.add(c.id);
        this.classes.set(c.id, migrated);
      } catch {
        this.unreadable.push(f);
      }
    }
  }

  private path(id: string): string {
    return join(this.dir, `${id}.json`);
  }

  /** 다 쓴 뒤에 이름을 바꾸므로 중간에 꺼져도 앞의 파일이 남음. 변환된 옛 반은 첫 저장 전에 한 번 사본을 남김 */
  save(c: ClassRec): void {
    if (this.needsBackup.has(c.id)) {
      this.backup(c.id);
      this.needsBackup.delete(c.id);
    }
    c.updatedAt = new Date().toISOString();
    const tmp = `${this.path(c.id)}.new`;
    writeFileSync(tmp, JSON.stringify(c), { encoding: 'utf8', mode: 0o600 });
    for (let i = 0; ; i++) {
      try {
        renameSync(tmp, this.path(c.id));
        break;
      } catch (e) {
        // 백신이나 색인 프로그램이 잠깐 붙잡고 있을 수 있음
        if (i >= 4) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
    this.classes.set(c.id, c);
  }

  /** 응답을 바꾸기 전 파일을 바꿀 때마다 따로 남김. 앞서 남긴 것은 덮지 않음 */
  backup(id: string): void {
    if (!existsSync(this.path(id))) return;
    const at = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
    for (let i = 1; ; i++) {
      try {
        copyFileSync(this.path(id), `${this.path(id)}.before-${at}-${i}`, constants.COPYFILE_EXCL);
        return;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
    }
  }
}
