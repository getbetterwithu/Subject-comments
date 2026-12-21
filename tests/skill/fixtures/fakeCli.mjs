// 시험용 가짜 도구(agy·codex). 진짜 도구를 부르지 않는다.
// FAKE_DIR에 띄운 프로그램 번호(pids)와 지운 대화(cleaned)를 적고, 요청을 받으면 하위 프로그램을 띄운 채 끝나지 않는다.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_DIR;
const args = process.argv.slice(2);
const ID = '0e54fa24-63ed-4715-83df-91c4a92df565';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const hang = () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  appendFileSync(join(dir, 'pids'), `${process.pid}\n${child.pid}\n`);
  setInterval(() => {}, 1000);
};

if (args[0] === '--version') console.log('1.0.0');
else if (args[0] === 'login') console.log('Logged in using ChatGPT');
else if (args[0] === 'conversations') appendFileSync(join(dir, 'cleaned'), `${args.at(-1)}\n`);
else if (args[0] === 'exec') hang();
else {
  out({ event: 'init', conversation_id: ID });
  const probed = join(dir, 'probed');
  if (existsSync(probed) || process.env.FAKE_HANG_PROBE) hang();
  else {
    writeFileSync(probed, '');
    const tool = { conversation_id: ID, step_index: 2, step_type: 'tool', tool_name: 'search_web' };
    out({ event: 'step_update', step_update: { ...tool, state: 'ACTIVE' } });
    out({ event: 'step_update', step_update: { ...tool, state: 'ERROR', tool_info: { error: { message: 'tool call denied by pre-tool hook: blocked' } } } });
    out({ event: 'result', result: { conversation_id: ID, status: 'SUCCESS', response: '차단됨' } });
  }
}
