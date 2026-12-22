// 로그인 창: 그 도구의 공식 로그인을 이 창에서 그대로 띄운다. 입력한 것과 나온 글을 읽거나 남기지 않는다.
import { spawn } from 'node:child_process';

const { label, command, args } = JSON.parse(Buffer.from(process.env.SETEUK_LOGIN_JOB ?? '', 'base64').toString('utf8'));
delete process.env.SETEUK_LOGIN_JOB;
process.title = '학생부 작업실 로그인';
console.log(`\n ${label} 로그인\n\n 잠시 뒤 브라우저가 열리면 선생님 계정으로 로그인해 주세요.\n 비밀번호는 그 회사 로그인 화면에만 적습니다. 학생부 작업실은 받지 않습니다.\n`);
// 이 창에서 Ctrl+C를 누르면 로그인만 그만두고 아래 안내는 보인다.
process.on('SIGINT', () => {});

const child = spawn(command, args, { stdio: 'inherit' });
const end = (ok) => {
  console.log(ok
    ? '\n 로그인을 마쳤습니다. 이 창을 닫고 학생부 작업실에서 「상태 다시 확인」을 눌러 주세요.\n'
    : '\n 로그인을 마치지 못했습니다. 이 창을 닫고 다시 해 주세요.\n');
  process.exitCode = ok ? 0 : 1;
  // 글을 읽을 수 있게 창을 열어 둔다.
  if (process.stdin.isTTY) {
    console.log(' 엔터를 누르면 이 창이 닫힙니다.');
    process.stdin.resume();
    process.stdin.once('data', () => process.exit());
  }
};
child.once('error', () => end(false));
child.once('exit', (code) => end(code === 0));
