'use strict';

// Auto chooses a reasoning depth from the actual user request.
// Keep everyday questions fast; reserve high reasoning for genuinely involved work.
function resolveEffort(effort, prompt = '') {
  const value = String(effort || 'auto').trim().toLowerCase();
  if (value === 'low' || value === 'high') return value;
  if (value !== 'auto' && value !== '') return 'low';

  const text = String(prompt || '').trim();
  const highSignals = /\b(debug|troubleshoot|architect|architecture|implement|build|create|write code|refactor|optimi[sz]e|algorithm|proof|derive|calculate|multi[- ]step|step[- ]by[- ]step|compare|evaluate|analy[sz]e|research|investigate|design a system|plan|strategy|complex| подробно)\b/i;
  const explicitDepth = /\b(in detail|deep dive|thoroughly|comprehensive|reason carefully|think through|edge cases|all requirements)\b/i;
  const multiPart = (text.match(/\?/g) || []).length >= 2 || (text.match(/\b(and|also|then|after that|while|whereas)\b/gi) || []).length >= 3;
  return text.length > 700 || highSignals.test(text) || explicitDepth.test(text) || multiPart ? 'high' : 'low';
}

function reasoningEffort(effort, prompt = '') {
  return resolveEffort(effort, prompt);
}

function requestOptions(effort, prompt = '') {
  return { max_tokens: 16384, reasoning_effort: reasoningEffort(effort, prompt), chat_template_kwargs: { clear_thinking: true } };
}

function firstResponseTimeoutMs(configuredMs) {
  const configured = Number(configuredMs) || 6000;
  return Math.max(configured, 45000);
}

module.exports = { resolveEffort, reasoningEffort, requestOptions, firstResponseTimeoutMs };
