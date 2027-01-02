'use strict';

// GLM-5.3-Flash accepts low, high and max as distinct reasoning modes.
// Its API treats "medium" as max, so map the UI's Medium choice to High instead.
function reasoningEffort(effort) {
  const value = String(effort || 'auto').trim().toLowerCase();
  if (value === 'low') return 'low';
  if (value === 'medium' || value === 'high') return 'high';
  return 'max';
}

function requestOptions(effort) {
  return { max_tokens: 16384, reasoning_effort: reasoningEffort(effort), chat_template_kwargs: { clear_thinking: true } };
}

function firstResponseTimeoutMs(configuredMs) {
  const configured = Number(configuredMs) || 6000;
  return Math.max(configured, 45000);
}

module.exports = { reasoningEffort, requestOptions, firstResponseTimeoutMs };
