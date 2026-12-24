'use strict';
// Helpers for the Terminal agent: build the prompts, read the model's reply, and re-create files between steps.
const SYSTEM = `You are Saarthi's terminal agent. You complete the user's task by running shell commands, one step at a time, in a Linux sandbox.
RULES:
- Each reply is ONE step. Either:
  (a) a very short plan sentence, then exactly one fenced bash block with the commands to run now, or
  (b) a line starting with "FINAL:" followed by a short summary for the user (what you built, how to run it, anything that failed).
- Files you create stay in the working directory between steps. Use relative paths.
- You can use python3, node, npm and pip only if network is allowed; if a command says the network is blocked, use only the standard library.
- Never print or read secrets, environment files, /proc, or other users' data. Never use sudo.
- After writing code, RUN it and check the output. If it fails, read the error, fix the real cause and run again. Do not claim success unless a command output proves it.
- Keep each step small. Stop with FINAL: as soon as the task is done and verified (or clearly cannot be done).`;

function parseStep(text) {
  text = String(text || '').trim();
  const fin = /^\s*FINAL:\s*([\s\S]*)$/m.exec(text);
  const block = /```(?:bash|sh|shell)?\n([\s\S]*?)```/.exec(text);
  if (block && block[1].trim()) return { type: 'run', thought: text.slice(0, block.index).trim().slice(0, 300), command: block[1].trim().slice(0, 4000) };
  if (fin) return { type: 'final', summary: fin[1].trim().slice(0, 3000) };
  return { type: 'final', summary: text.slice(0, 1500) || 'The agent gave no answer.' };
}

const DANGEROUS = [/\/proc\//, /\.env\b/, /db\.json/, /\/etc\/(?:passwd|shadow)/, /\bsudo\b/, /\bsu\s+-/, /rm\s+-[a-z]*r[a-z]*f?\s+\/(?!\w)/, /:\(\)\s*\{/, /\bmkfs\b/, /\bdd\s+if=/, /process\.env/, /\benv\b\s*(?:\||$)/, /\bprintenv\b/, /\bssh\b/, /\bnc\s+-/, /\/dev\/tcp/];
function blocked(cmd) { return DANGEROUS.find(re => re.test(cmd)) ? 'That command touches something that is not allowed in the sandbox.' : ''; }

// Previous files are written back before each step because every step runs in a fresh folder.
function restoreScript(files, command) {
  let s = 'set -e\n';
  for (const f of files) {
    if (!f.b64 || !/^[\w./-]{1,120}$/.test(f.name) || f.name.includes('..') || f.name.startsWith('/')) continue;
    s += `mkdir -p "$(dirname '${f.name}')"; echo '${f.b64}' | base64 -d > '${f.name}'\n`;
  }
  return s + 'set +e\n' + command + '\n';
}
function mergeFiles(files, fresh) {
  const m = new Map(files.map(f => [f.name, f]));
  for (const f of fresh || []) if (f && f.name && f.b64) m.set(f.name, { name: f.name, size: f.size, mime: f.mime, b64: f.b64 });
  let total = 0; const out = [];
  for (const f of m.values()) { total += f.b64.length; if (total > 600000) break; out.push(f); }
  return out;
}
module.exports = { SYSTEM, parseStep, blocked, restoreScript, mergeFiles };
