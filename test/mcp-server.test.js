'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const mcp = require('../mcp-server');

function context() {
  let saves = 0;
  return { db: {}, get saves() { return saves; }, saveDb() { saves++; } };
}

test('MCP initialize negotiates a supported protocol version', () => {
  const response = mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, context());
  assert.equal(response.result.protocolVersion, '2025-06-18');
  assert.equal(response.result.serverInfo.name, 'saarthi-ai-team');
  assert.ok(response.result.capabilities.tools);
});

test('MCP lists the shared task tools', () => {
  const response = mcp.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, context());
  assert.deepEqual(response.result.tools.map(tool => tool.name), ['get_project_status', 'list_tasks', 'create_task', 'update_task']);
});

test('tasks can be created, listed, assigned and updated across calls', () => {
  const ctx = context();
  const created = mcp.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_task', arguments: { title: 'Implement MCP', assigned_to: 'ChatGPT' } } }, ctx);
  const task = created.result.structuredContent;
  assert.equal(task.status, 'todo');
  assert.equal(task.assignedTo, 'ChatGPT');
  const listed = mcp.handleMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_tasks', arguments: { assigned_to: 'chatgpt' } } }, ctx);
  assert.equal(listed.result.structuredContent.tasks[0].id, task.id);
  const updated = mcp.handleMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'update_task', arguments: { task_id: task.id, status: 'in_progress', comment: 'Implementation started.' } } }, ctx);
  assert.equal(updated.result.structuredContent.status, 'in_progress');
  assert.equal(updated.result.structuredContent.comments.length, 1);
  assert.equal(ctx.saves, 2);
});

test('notifications receive no JSON-RPC response', () => {
  assert.equal(mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, context()), null);
});

test('invalid tool calls are returned as tool errors without crashing the server', () => {
  const response = mcp.handleMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'unknown', arguments: {} } }, context());
  assert.equal(response.result.isError, true);
});

test('agents can send and receive shared team messages', () => {
  const ctx = context();
  const sent = mcp.handleMessage({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'send_team_message', arguments: { from: 'ChatGPT', to: 'Claude', subject: 'Review', message: 'Please review the MCP route.', kind: 'handoff' } } }, ctx);
  assert.equal(sent.result.structuredContent.to, 'Claude');
  const received = mcp.handleMessage({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'read_team_messages', arguments: { reader: 'claude' } } }, ctx);
  assert.equal(received.result.structuredContent.messages.length, 1);
  assert.equal(received.result.structuredContent.messages[0].message, 'Please review the MCP route.');
});

test('shared memory can be saved, searched and listed', () => {
  const ctx = context();
  mcp.handleMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'save_shared_memory', arguments: { title: 'Render hosting', content: 'Saarthi runs on Render free web service.', tags: ['hosting'], saved_by: 'human' } } }, ctx);
  const found = mcp.handleMessage({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'search_shared_memory', arguments: { query: 'Render hosting' } } }, ctx);
  assert.equal(found.result.structuredContent.memories.length, 1);
  const listed = mcp.handleMessage({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'list_shared_memory', arguments: {} } }, ctx);
  assert.equal(listed.result.structuredContent.total, 1);
});
