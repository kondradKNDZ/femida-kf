// Файли ядра в пам’яті з чергою записів на диск (src/core/shims/fs.js)
const test = require('node:test');
const assert = require('node:assert/strict');

test('збереження Store: тимчасовий файл і перейменування — один атомарний запис; зайнятий файл не замінюється', async () => {
  const fs = (await import('../src/core/shims/fs.js')).default;
  const ops = [];
  const host = {
    write: async (p, buf, atomic) => { ops.push(['write', p, buf.toString(), atomic]); },
    rename: async (a, b) => { ops.push(['rename', a, b]); },
    copy: async (a, b) => { ops.push(['copy', a, b]); },
    mkdir: async () => {},
  };
  fs.init(host, { files: { 'C:\\d\\femida.json': Buffer.from('старе').toString('base64') }, busy: ['C:\\d\\assets\\a.png'] });
  assert.equal(fs.readFileSync('c:\\D\\femida.json', 'utf8'), 'старе');
  assert.throws(() => fs.readFileSync('C:\\d\\assets\\a.png'), { code: 'EBUSY' });
  assert.throws(() => fs.readFileSync('C:\\d\\nemaie'), { code: 'ENOENT' });

  const fd = fs.openSync('C:\\d\\femida.json.tmp', 'w');
  fs.writeFileSync(fd, 'нове');
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  fs.copyFileSync('C:\\d\\femida.json', 'C:\\d\\femida.json.bak');
  fs.renameSync('C:\\d\\femida.json.tmp', 'C:\\d\\femida.json');
  await fs.idle();
  assert.deepEqual(ops, [['copy', 'C:\\d\\femida.json', 'C:\\d\\femida.json.bak'], ['write', 'C:\\d\\femida.json', 'нове', true]]);
  assert.equal(fs.readFileSync('C:\\d\\femida.json', 'utf8'), 'нове');
  assert.equal(fs.readFileSync('C:\\d\\femida.json.bak', 'utf8'), 'старе');
  assert.equal(fs.existsSync('C:\\d\\femida.json.tmp'), false);

  fs.closeSync({ path: 'C:\\d\\assets\\a.png.tmp', data: Buffer.from('x') });
  assert.throws(() => fs.renameSync('C:\\d\\assets\\a.png.tmp', 'C:\\d\\assets\\a.png'), { code: 'EBUSY' });

  // Невдалий запис не зупиняє чергу, а повідомляється
  const failed = [];
  fs.init({ ...host, write: async () => { throw new Error('ENOSPC: диск'); } }, { files: {} }, (e) => failed.push(e.message));
  fs.writeFileSync('C:\\d\\x.png', 'a');
  fs.writeFileSync('C:\\d\\y.png', 'b');
  await fs.idle();
  assert.equal(failed.length, 2);
});
