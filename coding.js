'use strict';
// Saarthi coding helpers (pure functions, no network). Owner: Claude. See TASKS.md.

const CODE_WORDS = /\b(code|coding|script|function|class|method|variable|loop|array|string|regex|algorithm|program|programming|app|application|website|webpage|web page|html|css|javascript|typescript|js|ts|node|nodejs|express|react|vue|angular|next\.?js|python|django|flask|fastapi|java|kotlin|swift|c\+\+|c#|golang|rust|php|ruby|sql|mysql|postgres|mongodb|database|query|api|endpoint|rest|json|yaml|docker|git|github|bash|shell|terminal|command line|cli|npm|pip|package|library|framework|compile|compiler|syntax|debug|bug|error|exception|traceback|stack trace|crash|refactor|unit test|testing|deploy|backend|frontend|full[- ]?stack|android|flutter|arduino|leetcode|dsa)\b/i;
const ACTION_WORDS = /\b(write|make|build|create|code|develop|implement|generate|fix|debug|solve|convert|translate|port|refactor|optimi[sz]e|explain|review|improve|add|modify|edit|update|complete|finish|run|test)\b/i;
const FENCE = /```/;

// True when the message is about writing, fixing or explaining code.
function isCodingRequest(text) {
  const t = String(text || '').slice(0, 4000);
  if (t.trim().length < 6) return false;
  if (FENCE.test(t)) return true;
  if (/\b(traceback|stack trace|syntaxerror|typeerror|referenceerror|nameerror|undefined is not|cannot read propert|segmentation fault|exception in thread|npm err|module not found|command not found)\b/i.test(t)) return true;
  if (/\b(leetcode|hackerrank|codeforces|dsa)\b/i.test(t)) return true;
  return CODE_WORDS.test(t) && ACTION_WORDS.test(t);
}

const LANG_ALIASES = { js: 'node', javascript: 'node', node: 'node', nodejs: 'node', mjs: 'node', py: 'python', python: 'python', python3: 'python', sh: 'bash', bash: 'bash', shell: 'bash', zsh: 'bash' };
function runnerLanguage(lang) { return LANG_ALIASES[String(lang || '').toLowerCase()] || null; }

// All fenced blocks in a markdown answer: [{ lang, code }]
function fencedBlocks(markdown) {
  const out = [];
  const re = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(String(markdown || '')))) out.push({ lang: (m[1] || '').toLowerCase(), code: m[2].replace(/\s+$/, '') });
  return out;
}

// The block a fixing model returned: the largest block in the wanted language (or any block), else null.
function extractFixedCode(markdown, lang) {
  const blocks = fencedBlocks(markdown);
  if (!blocks.length) return null;
  const want = runnerLanguage(lang);
  const same = blocks.filter(b => runnerLanguage(b.lang) === want);
  const pool = same.length ? same : blocks;
  return pool.sort((a, b) => b.code.length - a.code.length)[0].code || null;
}

function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n) + '\n…(cut)' : s; }

function fixMessages({ task, language, code, stdout, stderr, error, timedOut, exitCode }) {
  const problem = timedOut ? 'The program ran past the time limit (it may loop forever or wait for input).'
    : error ? String(error) : `It exited with code ${exitCode}.`;
  return [
    { role: 'system', content: 'You are a senior software engineer fixing a program that failed when it was run. Return ONLY the complete corrected program in ONE fenced code block (same language). Keep every feature; change only what is needed. Never wait for user input (use sample values instead). No explanation outside the code block.' },
    { role: 'user', content: `${task ? 'What the program should do: ' + clip(task, 600) + '\n\n' : ''}Language: ${language}\n\nCode:\n\`\`\`${language}\n${clip(code, 14000)}\n\`\`\`\n\nProblem: ${problem}\n${stderr ? '\nError output:\n' + clip(stderr, 2500) : ''}${stdout ? '\nProgram output so far:\n' + clip(stdout, 800) : ''}` }
  ];
}

function reviewMessages({ task, language, code }) {
  return [
    { role: 'system', content: 'You are a strict code reviewer. List at most 5 real problems (bugs, unhandled edge cases, security risks, wrong output). One short line each, starting with "- ". If the code is fine, reply exactly: OK' },
    { role: 'user', content: `${task ? 'Goal: ' + clip(task, 500) + '\n' : ''}Language: ${language}\n\`\`\`${language}\n${clip(code, 12000)}\n\`\`\`` }
  ];
}

function parseReview(text) {
  const t = String(text || '').trim();
  if (!t || /^ok\b/i.test(t)) return [];
  return t.split('\n').map(l => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim()).filter(l => l.length > 4 && !/^ok$/i.test(l)).slice(0, 5).map(l => l.slice(0, 220));
}

function testMessages({ task, language, code }) {
  const how = language === 'python' ? 'plain assert statements (no pytest); print "ALL TESTS PASSED" at the end' : language === 'node' ? 'the built-in node:assert module (const assert = require("node:assert")); print "ALL TESTS PASSED" at the end' : 'simple checks that exit 1 on failure; print "ALL TESTS PASSED" at the end';
  return [
    { role: 'system', content: `You write short tests for a program. The tests will be appended to the END of the program in the same file, so they can call its functions directly. Use ${how}. Cover normal use, an edge case and one invalid input. Do not repeat the program. Do not read user input. If the program is only a script that prints output with no reusable functions, test nothing risky: just re-check the key value with an assert. Return ONLY the test code in ONE fenced code block.` },
    { role: 'user', content: `${task ? 'Goal: ' + clip(task, 500) + '\n' : ''}Language: ${language}\n\`\`\`${language}\n${clip(code, 12000)}\n\`\`\`` }
  ];
}

module.exports = { testMessages, isCodingRequest, runnerLanguage, fencedBlocks, extractFixedCode, fixMessages, reviewMessages, parseReview };
