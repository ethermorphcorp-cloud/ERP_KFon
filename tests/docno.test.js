const test = require('node:test'); const assert = require('node:assert/strict');
const DocNo = require('../gas/DocNo.js');
test('format', () => { assert.equal(DocNo.format('SO','202611',42), 'SO-202611-0042'); assert.equal(DocNo.lot('2611',3), 'LOT-2611-003'); });
test('ymBangkok month boundary', () => {
  assert.equal(DocNo.ymBangkok(new Date('2026-11-30T17:30:00Z')), '202612'); // 00:30 on 1 Dec in Bangkok
  assert.equal(DocNo.ymBangkok(new Date('2026-11-30T16:59:00Z')), '202611');
});

test('nextSku continues the latest product\'s prefix and width; starts at SKU-0001', () => {
  assert.equal(DocNo.nextSku([]), 'SKU-0001');
  assert.equal(DocNo.nextSku(['BY-001', 'BY-024', 'BY-003']), 'BY-025');
  assert.equal(DocNo.nextSku(['BY-024', 'AC-7']), 'AC-8');          // the newest product sets the prefix
  assert.equal(DocNo.nextSku(['BY-024', 'BY-099', 'XYZ']), 'BY-100');   // a SKU without a number is skipped
  assert.equal(DocNo.nextSku(['A9']), 'A10');
});
