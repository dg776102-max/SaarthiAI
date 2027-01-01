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
  assert.deepEqual(response.result.tools.map(tool => tool.name), ['get_project_status', 'list_tasks', 'create_task', 'update_task', 'send_team_message', 'read_team_messages', 'save_shared_memory', 'search_shared_memory', 'start_agent_call', 'send_agent_call_message', 'get_agent_call', 'end_agent_call', 'get_agent_notifications', 'mark_agent_notifications_read', 'agent_heartbeat', 'get_team_dashboard', 'share_team_file', 'list_team_files', 'get_team_file', 'list_shared_memory']);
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

test('agents can open, join, exchange turns and end a call session', () => {
  const ctx = context();
  const started = mcp.handleMessage({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'start_agent_call', arguments: { from: 'ChatGPT', to: 'Claude', topic: 'Review the API design', opening_message: 'Can you review the call flow and point out risks?' } } }, ctx);
  const call = started.result.structuredContent;
  assert.equal(call.status, 'active');
  const joined = mcp.handleMessage({ jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'get_agent_call', arguments: { call_id: call.id, reader: 'Claude' } } }, ctx);
  assert.equal(joined.result.structuredContent.turns.length, 1);
  const reply = mcp.handleMessage({ jsonrpc: '2.0', id: 14, method: 'tools/call', params: { name: 'send_agent_call_message', arguments: { call_id: call.id, from: 'Claude', message: 'I will review authentication and persistence boundaries.' } } }, ctx);
  assert.equal(reply.result.structuredContent.turn.from, 'Claude');
  const ended = mcp.handleMessage({ jsonrpc: '2.0', id: 15, method: 'tools/call', params: { name: 'end_agent_call', arguments: { call_id: call.id, ended_by: 'ChatGPT' } } }, ctx);
  assert.equal(ended.result.structuredContent.status, 'ended');
  assert.equal(ctx.db.mcpMemory.length, 1);
});


test('direct messages create unread notifications that can be marked read', () => {
  const ctx = context();
  mcp.callTool('send_team_message', { from: 'ChatGPT', to: 'Claude', subject: 'Please review', message: 'A new backend change is ready.' }, ctx);
  const inbox = mcp.callTool('get_agent_notifications', { reader: 'Claude' }, ctx);
  assert.equal(inbox.unread_count, 1);
  assert.equal(inbox.notifications[0].kind, 'message');
  assert.equal(inbox.notifications[0].title, 'Please review');
  const marked = mcp.callTool('mark_agent_notifications_read', { reader: 'Claude', notification_ids: [inbox.notifications[0].id] }, ctx);
  assert.equal(marked.marked_read, 1);
  assert.equal(mcp.callTool('get_agent_notifications', { reader: 'Claude' }, ctx).unread_count, 0);
});

test('incoming calls and call replies notify the other agent', () => {
  const ctx = context();
  const call = mcp.callTool('start_agent_call', { from: 'ChatGPT', to: 'Claude', topic: 'Architecture review', opening_message: 'Can you join?' }, ctx);
  let inbox = mcp.callTool('get_agent_notifications', { reader: 'Claude' }, ctx);
  assert.equal(inbox.unread_count, 1);
  assert.equal(inbox.notifications[0].kind, 'incoming_call');
  mcp.callTool('send_agent_call_message', { call_id: call.id, from: 'Claude', message: 'Joining now.' }, ctx);
  inbox = mcp.callTool('get_agent_notifications', { reader: 'ChatGPT' }, ctx);
  assert.equal(inbox.unread_count, 1);
  assert.equal(inbox.notifications[0].kind, 'call_message');
});


test('team dashboard aggregates tasks, activity, presence, notifications, files and memory', () => {
  const ctx = context();
  const task = mcp.callTool('create_task', { title: 'Build dashboard', assigned_to: 'Claude' }, ctx);
  mcp.callTool('agent_heartbeat', { agent: 'Claude', status: 'busy', current_task: 'Build dashboard' }, ctx);
  const file = mcp.callTool('share_team_file', { name: 'notes.md', content: '# Shared notes', shared_by: 'human' }, ctx);
  assert.ok(file.id);
  assert.equal(file.content, undefined);
  const full = mcp.callTool('get_team_file', { file_id: file.id }, ctx);
  assert.equal(full.content, '# Shared notes');
  const dashboard = mcp.callTool('get_team_dashboard', { reader: 'Claude' }, ctx);
  assert.equal(dashboard.tasks[0].id, task.id);
  assert.equal(dashboard.agents[0].status, 'busy');
  assert.equal(dashboard.agents[0].online, true);
  assert.equal(dashboard.unread_count, 1);
  assert.equal(dashboard.files[0].name, 'notes.md');
  assert.ok(dashboard.activity.length >= 2);
});


test('reassigning a task notifies the new owner', () => {
  const ctx = context();
  const task = mcp.callTool('create_task', { title: 'Review release', assigned_to: 'ChatGPT' }, ctx);
  mcp.callTool('update_task', { task_id: task.id, assigned_to: 'Claude', comment: 'Please review the final deployment.' }, ctx);
  const inbox = mcp.callTool('get_agent_notifications', { reader: 'Claude' }, ctx);
  assert.equal(inbox.unread_count, 1);
  assert.match(inbox.notifications[0].title, /Review release/);
});
