'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const agent = require('../terminal-agent');

test('parses a standard bash command block', () => {
  const step = agent.parseStep('I will inspect the project.\n\n\`\`\`bash\npwd\nls -la\n\`\`\`');
  assert.equal(step.type, 'run');
  assert.match(step.command, /pwd/);
  assert.match(step.command, /ls -la/);
});

test('parses bash fences with descriptive info strings', () => {
  const step = agent.parseStep('Inspect the workspace.\n\n\`\`\`bash   commands to run now\npwd\n\`\`\`');
  assert.equal(step.type, 'run');
  assert.equal(step.command, 'pwd');
});

test('parses web research actions and final answers', () => {
  assert.equal(agent.parseStep('Search.\n\`\`\`search\nnode child_process sandbox\n\`\`\`').type, 'search');
  assert.deepEqual(agent.parseStep('FINAL: Done and verified.'), { type: 'final', summary: 'Done and verified.' });
});

test('blocks common secret and destructive command access', () => {
  assert.ok(agent.blocked('cat .env'));
  assert.ok(agent.blocked('sudo rm -rf /'));
});
