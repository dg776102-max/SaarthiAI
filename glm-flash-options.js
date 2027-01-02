'use strict';

// NVIDIA documents GLM-5.3-Flash as defaulting to maximum reasoning. Its reasoning
// tokens consume max_tokens and are streamed before visible answer content. Keep the
// coding route responsive while reserving enough output budget for code.
function requestOptions(effort) {
  return {
    max_tokens: 16384,
    reasoning_effort: effort === 'low' ? 'low' : 'high'
  };
}

// GLM can spend longer preparing its first streamed reasoning chunk than smaller
// chat models. Do not prematurely abandon the primary coder after the old 20s window.
function firstResponseTimeoutMs(configuredMs) {
  const configured = Number(configuredMs) || 6000;
  return Math.max(configured, 45000);
}

module.exports = { requestOptions, firstResponseTimeoutMs };
