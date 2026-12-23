'use strict';
// Quality audit helpers for generated code. Everything here is deterministic: no model, no invented results.

const RULES = [
  ['high', /\beval\s*\(/, 'Uses eval(): lets text run as code'],
  ['high', /new\s+Function\s*\(/, 'Uses new Function(): lets text run as code'],
  ['high', /\bpickle\.loads?\s*\(/, 'pickle can run attacker code when loading untrusted data'],
  ['high', /yaml\.load\s*\((?![^)]*Loader\s*=\s*(?:yaml\.)?Safe)/, 'yaml.load without SafeLoader can run code'],
  ['high', /subprocess\.[a-z_]+\([^)]*shell\s*=\s*True/, 'subprocess with shell=True can allow command injection'],
  ['high', /child_process[\s\S]{0,80}\bexec\s*\(\s*(?:`[^`]*\$\{|[^)]*\+)/, 'Shell command built from variables (command injection risk)'],
  ['high', /(?:SELECT|INSERT|UPDATE|DELETE)\b[^;\n]{0,120}(?:\$\{|["']\s*\+\s*\w|%s["']?\s*%|\.format\(|f["'][^"']*\{)/i, 'SQL built by joining strings (SQL injection risk). Use parameters (?, $1, :name)'],
  ['high', /(?:api[_-]?key|secret|token|passwd|password)\s*[:=]\s*["'][A-Za-z0-9_\-\/+=]{12,}["']/i, 'Secret or password written inside the code'],
  ['high', /\b(?:sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_\-]{30,})/, 'Looks like a real API key inside the code'],
  ['medium', /\.innerHTML\s*=|document\.write\s*\(|dangerouslySetInnerHTML/, 'Writes raw HTML into the page (XSS risk if it holds user text)'],
  ['medium', /Access-Control-Allow-Origin['"]?\s*[:,]\s*['"]\*|cors\(\s*\)/, 'CORS allows every website'],
  ['medium', /\b(?:md5|sha1)\b/i, 'MD5/SHA-1 are weak. Use bcrypt/argon2 for passwords'],
  ['medium', /Math\.random\s*\(\)[^;\n]*(?:token|session|secret|password|id)\b|(?:token|session|secret|password)[^;\n]*Math\.random\s*\(\)/i, 'Math.random is not safe for tokens. Use crypto.randomBytes'],
  ['medium', /verify\s*=\s*False|rejectUnauthorized\s*:\s*false/, 'TLS certificate checking turned off'],
  ['medium', /debug\s*=\s*True|app\.run\([^)]*debug\s*=\s*True/, 'Debug mode on (leaks internals in production)'],
];

function lineOf(code, idx) { return code.slice(0, idx).split('\n').length; }

function securityScan(code) {
  code = String(code || '');
  const findings = [];
  for (const [sev, re, msg] of RULES) {
    const g = new RegExp(re.source, re.flags.replace('g', '') + 'g');
    let m, n = 0;
    while ((m = g.exec(code)) && n++ < 3) findings.push({ severity: sev, line: lineOf(code, m.index), message: msg });
  }
  const hasRoutes = /\b(?:app|router)\.(?:get|post|put|patch|delete)\s*\(|@app\.(?:route|get|post|put|delete)|@router\.(?:get|post)|http\.createServer/.test(code);
  if (hasRoutes) {
    if (!/\b(?:auth|jwt|bearer|passport|session|login_required|token|Depends\()/i.test(code))
      findings.push({ severity: 'high', line: 0, message: 'Web routes found but no login/authentication code (anyone can call them)' });
    if (/(?:\/:\w*id\b|<(?:int:)?\w*id>|\{\w*id\})/i.test(code) && !/(?:owner|user_?id|req\.user|current_user|belongs|permission|forbidden|403)/i.test(code))
      findings.push({ severity: 'high', line: 0, message: 'Routes take an id but nothing checks the id belongs to the user (IDOR risk)' });
    if (/\b(?:cookie|session)\b/i.test(code) && /\.(?:post|put|delete)\(|methods=\[[^\]]*POST/i.test(code) && !/csrf|samesite|xsrf/i.test(code))
      findings.push({ severity: 'medium', line: 0, message: 'Cookie/session login with state-changing routes but no CSRF protection or SameSite setting' });
    if (/\b(?:socket\.io|io\.on\(|WebSocket|websockets)\b/.test(code) && !/(?:member|authorize|auth|token|verify)/i.test(code))
      findings.push({ severity: 'high', line: 0, message: 'Socket connections found with no membership/authorization check' });
    if (!/(?:rate.?limit|slowapi|express-rate-limit|limiter)/i.test(code))
      findings.push({ severity: 'low', line: 0, message: 'No rate limiting found' });
  }
  return findings;
}

function detect(code, language) {
  code = String(code || '');
  return {
    backend: /\b(?:express\s*\(|require\(['"]express|from\s+flask|import\s+flask|fastapi|http\.createServer|aiohttp|django)\b/i.test(code),
    frontend: /<html|<body|document\.getElementById|document\.querySelector|react|vue\b/i.test(code),
    database: /\b(?:sqlite3?|better-sqlite3|mongodb|mongoose|psycopg2?|pg\b|mysql|sequelize|prisma|sqlalchemy|redis)\b/i.test(code),
    tests: /(?:def\s+test_|unittest|pytest|\bassert\b|describe\(|\bit\(['"]|node:assert|ALL TESTS PASSED)/.test(code)
  };
}

// Small programs that the runner executes to check syntax / imports (they receive the user's code as a JSON string).
function syntaxProgram(language, code) {
  const src = JSON.stringify(String(code));
  if (language === 'python') return `src = ${src}\ntry:\n    compile(src, 'main.py', 'exec')\n    print('SYNTAX_OK')\nexcept SyntaxError as e:\n    print('SYNTAX_FAIL line %s: %s' % (e.lineno, e.msg))\n`;
  if (language === 'node') return `const src = ${src};\nif (/^\\s*(?:import\\s.+from|export\\s)/m.test(src)) { console.log('SYNTAX_SKIP'); }\nelse { try { new (require('vm').Script)('(async function(){' + src + '\\n})'); console.log('SYNTAX_OK'); } catch (e) { console.log('SYNTAX_FAIL ' + e.message); } }\n`;
  return null;
}
function importsProgram(language, code) {
  const src = JSON.stringify(String(code));
  if (language === 'python') return `import re, importlib.util, sys\nsrc = ${src}\nmods = set(re.findall(r'^\\s*(?:from|import)\\s+([A-Za-z_][\\w]*)', src, re.M))\nbad = sorted(m for m in mods if m not in sys.stdlib_module_names and importlib.util.find_spec(m) is None)\nprint('IMPORTS_MISSING ' + ','.join(bad) if bad else 'IMPORTS_OK')\n`;
  if (language === 'node') return `const src = ${src};\nconst mods = new Set([...src.matchAll(/require\\(\\s*['"]([^'".\\/][^'"]*)['"]\\s*\\)/g)].map(m => m[1]));\nconst bad = [...mods].filter(m => { try { require.resolve(m); return false; } catch (e) { return !require('module').builtinModules.includes(m.replace(/^node:/, '')); } });\nconsole.log(bad.length ? 'IMPORTS_MISSING ' + bad.join(',') : 'IMPORTS_OK');\n`;
  return null;
}

function buildReport({ syntax, imports, run, security, det }) {
  // Each row: [name, status, detail]. Statuses: PASS, FAIL, WARN, NOT RUN, NOT APPLICABLE
  const rows = [];
  rows.push(['Syntax', syntax.status, syntax.detail]);
  rows.push(['Imports / packages', imports.status, imports.detail]);
  rows.push(['Build / run', run.status, run.detail]);
  rows.push(['Backend', det.backend ? (run.started ? 'PASS' : run.status === 'FAIL' ? 'FAIL' : 'NOT RUN') : 'NOT APPLICABLE', det.backend ? (run.started ? 'Server code started without crashing (ran until the time limit).' : 'Could not confirm the server starts.') : 'No server code found.']);
  rows.push(['Frontend', det.frontend ? 'NOT RUN' : 'NOT APPLICABLE', det.frontend ? 'Page code found, but this audit cannot open a browser. Use Website preview to look at it.' : 'No page code found.']);
  rows.push(['Database', det.database ? 'NOT RUN' : 'NOT APPLICABLE', det.database ? 'Database code found. Tables, queries and migrations were not exercised.' : 'No database code found.']);
  const high = security.filter(f => f.severity === 'high').length, med = security.filter(f => f.severity === 'medium').length;
  rows.push(['Security (static scan)', high ? 'FAIL' : (med || security.length) ? 'WARN' : 'PASS', high ? high + ' serious issue(s), ' + med + ' medium. This is a pattern scan, not a full security audit.' : (security.length ? security.length + ' warning(s). This is a pattern scan, not a full security audit.' : 'No known risky patterns found. This is a pattern scan, not a full security audit.')]);
  rows.push(['Tests', det.tests ? (run.status === 'PASS' ? 'PASS' : run.status === 'FAIL' ? 'FAIL' : 'NOT RUN') : 'NOT RUN', det.tests ? 'Tests found in the code; result is the run result above.' : 'No tests in this code. Use "Write tests" first.']);
  const blockers = [];
  rows.forEach(r => { if (r[1] === 'FAIL') blockers.push(r[0] + ' failed'); if (r[1] === 'NOT RUN') blockers.push(r[0] + ' not run'); if (r[1] === 'WARN') blockers.push(r[0] + ' has warnings'); });
  blockers.push('Login/permissions, integration tests and load behaviour need a real human review');
  rows.push(['Production readiness', 'NOT VERIFIED', blockers.join('; ') + '.']);
  return rows;
}

module.exports = { securityScan, detect, syntaxProgram, importsProgram, buildReport };
