'use strict';

// Keep the thinking selector deliberately binary: routine requests stay fast,
// while genuinely involved work gets the deeper reasoning budget.
function resolveEffort(effort, prompt = '') {
  const value = String(effort || 'auto').trim().toLowerCase();
  if (value === 'low' || value === 'high') return value;
  if (value !== 'auto' && value !== '') return 'low';

  const text = String(prompt || '').trim();
  if (!text) return 'low';

  const explicitHigh = /\b(deep dive|in detail|thoroughly|comprehensive|reason carefully|think through|edge cases|all requirements|production[- ]ready|end[- ]to[- ]end)\b/i.test(text);
  const technicalWork = /\b(debug|troubleshoot|refactor|architect(?:ure)?|implement|write code|fix (?:this|the) code|optimi[sz]e|algorithm|proof|derive|multi[- ]step|step[- ]by[- ]step|investigate|research|evaluate|analy[sz]e|compare|trade[- ]offs?|security audit|test suite|unit tests|integration tests)\b/i.test(text);
  const complexBuild = /\b(build|create|design|develop)\b.{0,70}\b(full[- ]stack|application|app|website|platform|system|backend|frontend|api|architecture|automation|workflow)\b/i.test(text);
  const codePayload = /```|\bfunction\s+\w+\s*\(|\bconst\s+\w+\s*=|\bimport\s+[\w{*]|\bexport\s+(?:default|const|function)\b|\b(?:stack trace|traceback|exception|error log|typeerror|syntaxerror)\b/i.test(text);
  const questions = (text.match(/\?/g) || []).length;
  const conjunctions = (text.match(/\b(and|also|then|after that|while|whereas|plus)\b/gi) || []).length;
  const structuredItems = (text.match(/^\s*(?:[-*•]|\d+[.)])\s+/gm) || []).length;

  return text.length >= 700 || explicitHigh || technicalWork || complexBuild ||
    codePayload || questions >= 2 || conjunctions >= 3 || structuredItems >= 3
    ? 'high'
    : 'low';
}

function reasoningEffort(effort, prompt = '') {
  return resolveEffort(effort, prompt);
}

function requestOptions(effort, prompt = '') {
  return {
    max_tokens: 16384,
    reasoning_effort: reasoningEffort(effort, prompt),
    chat_template_kwargs: { clear_thinking: true }
  };
}

function firstResponseTimeoutMs(configuredMs) {
  const configured = Number(configuredMs) || 6000;
  return Math.max(configured, 45000);
}

module.exports = { resolveEffort, reasoningEffort, requestOptions, firstResponseTimeoutMs };
