const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../gas/BackupCalc.js');

test('name in Bangkok time', () => assert.equal(B.name(new Date('2026-11-28T19:05:00Z')), 'ERP คุณฝน backup 2026-11-29 0205'));
test('keeps the newest n', () => {
  const files = [{id:'a', created:1}, {id:'b', created:5}, {id:'c', created:3}, {id:'d', created:4}];
  assert.deepEqual(B.toTrash(files, 2).sort(), ['a', 'c']);
  assert.deepEqual(B.toTrash(files, 30), []);
});
test('folder id from link or raw id', () => {
  const id = '1mA9WeRRSgS3FclG6ryWybBq1TiZcVjGb';
  assert.equal(B.folderId(id), id);
  assert.equal(B.folderId('https://drive.google.com/drive/folders/' + id + '?usp=sharing'), id);
  assert.equal(B.folderId('  https://drive.google.com/drive/u/0/folders/' + id + '  '), id);
  assert.throws(() => B.folderId('https://example.com/x'), /ลิงก์โฟลเดอร์/);
  assert.throws(() => B.folderId(''), /ลิงก์โฟลเดอร์/);
});
