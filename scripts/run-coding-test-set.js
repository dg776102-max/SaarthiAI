'use strict';

const fs = require('fs');
const path = require('path');
const { isCodingRequest } = require('../coding');

const file = path.join(__dirname, '..', 'test', 'coding-prompts.json');
const prompts = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(prompts) || prompts.length !== 30) throw new Error(`Expected exactly 30 coding prompts, found ${prompts.length}`);
const failures = prompts.filter(item => !item || typeof item.prompt !== 'string' || !isCodingRequest(item.prompt));
if (failures.length) {
  console.error('Coding test set failures:');
  failures.forEach(item => console.error(`- ${item && item.label || 'unknown'}: ${item && item.prompt || 'invalid prompt'}`));
  process.exitCode = 1;
} else {
  console.log(`Coding test set passed: ${prompts.length}/${prompts.length} prompts detected.`);
}
