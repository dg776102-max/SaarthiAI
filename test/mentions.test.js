'use strict';
const test = require('node:test');
const assert = require('node:assert');
const m = require('../mentions');

const items = m.catalog({ plugins: [{ id: 'youtube', name: 'YouTube', about: 'videos', connected: false }], devices: [{ id: '1', name: 'My Laptop', online: true }] });
test('mentions are read from text, not from email addresses', () => {
  assert.deepStrictEqual(m.parse('mail a@b.com then @youtube and @Code-Review @youtube'), ['youtube', 'code-review']);
});
test('the note says what is connected and switches skills on', () => {
  assert.match(m.note('@youtube stats', items), /NOT connected/);
  assert.match(m.note('@code-review this', items), /Review the code/);
  assert.match(m.note('@my-laptop list files', items), /own device "My Laptop"/);
  assert.match(m.note('what are my @skills', items), /@debug/);
  assert.strictEqual(m.note('no mention @nobody', items), '');
});
