import test from 'node:test';
import assert from 'node:assert/strict';
import { readTargets } from '../src/read-targets.ts';

const root = String.raw`C:\repo\.penro\one`;
const file = `${root}\\tool-out\\t01.txt`;
const shell = (command: string, directory = root) =>
  readTargets('bash', JSON.stringify({ command }), directory);

test('Windows archive paths survive shell quoting and inline scripts', () => {
  for (const command of [
    `echo ok && cat ${file}`,
    `head -n 20 "${file}"`,
    `cat '${file}'`,
    `python3 -c "open('${file}').read()"`,
    `cat <"${file.replaceAll('\\', '\\\\')}"`,
    `cat ${file.replaceAll('\\', '/')}`,
  ]) assert.deepEqual(shell(command), ['tool-out/t01.txt'], command);
});

test('Windows archive roots containing spaces remain whole in input operands', () => {
  const directory = String.raw`D:\My Files (local)\.penro\one`;
  const path = `${directory}\\tool-out\\t01.txt`;
  assert.deepEqual(readTargets('read', JSON.stringify({ file_path: path }), directory), ['tool-out/t01.txt']);
  assert.deepEqual(shell(`cat "${path}"`, directory), ['tool-out/t01.txt']);
  assert.deepEqual(shell(`python -c "open('${path}').read()"`, directory), ['tool-out/t01.txt']);
});

test('Windows shell reads ignore other sessions, traversals, output paths and search patterns', () => {
  for (const command of [
    `cat "${root}other\\tool-out\\t01.txt"`,
    `cat "${root}\\..\\two\\tool-out\\t01.txt"`,
    `cat "${root}\\..\\two\\history.txt"`,
    `cat foo > "${file}"`,
    `echo "${file}"`,
    `grep -e "${file}" other`,
    `false && cat "${file}"`,
  ]) assert.deepEqual(shell(command), [], command);
});

test('POSIX commands still consume shell escapes and line continuations', () => {
  const directory = '/work/fixtures/.penro/one';
  assert.deepEqual(shell(`cat ${directory}/tool-out/\\t01.txt`, directory), ['tool-out/t01.txt']);
  assert.deepEqual(shell(`cat ${directory}/tool-out/\\\nt01.txt`, directory), ['tool-out/t01.txt']);
  assert.deepEqual(shell('echo ok \\&\\& cat .penro/history.txt', directory), []);
});

test('read accounting preserves literal roots and Windows drive spelling but not directory case aliases', () => {
  const read = (path:string, directory:string) => readTargets('read', JSON.stringify({path}), directory);
  const directory = '/work/My Files/one';
  assert.deepEqual(read(directory + '/history.txt', directory), ['history.txt']);
  assert.deepEqual(shell('cat "' + directory + '/tool-out/t01.txt"', directory), ['tool-out/t01.txt']);
  const quoted = "/work/Ann's Files/one";
  assert.deepEqual(read(quoted + '/tool-out/t01.txt', quoted), ['tool-out/t01.txt']);
  assert.deepEqual(read('c:/Docs/one/tool-out/t01.txt', 'C:/Docs/one'), ['tool-out/t01.txt']);
  assert.deepEqual(read('C:/Docs/one/tool-out/t01.txt', 'c:/Docs/one'), ['tool-out/t01.txt']);
  // Windows supports case-sensitive directories: no general case-insensitive shortcut.
  assert.deepEqual(read('C:/DOCS/one/tool-out/t01.txt', 'c:/Docs/one'), []);
  assert.deepEqual(read(directory + '-old/tool-out/t01.txt', directory), []);
});
