'use strict';

// Stateless MCP Streamable HTTP endpoint for sharing a small Saarthi team task board
// between compatible clients (for example, ChatGPT and Claude).
const crypto = require('crypto');

const PROTOCOL_VERSIONS = new Set(['2025-11-25', '2025-06-18', '2025-03-26']);
const TASK_STATUSES = new Set(['todo', 'in_progress', 'blocked', 'done']);

function errorResponse(id, code, message, data) {
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

function resultResponse(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function taskText(task) {
  return JSON.stringify(task, null, 2);
}

function cleanText(value, max, fallback = '') {
  return typeof value === 'string' ? value.trim().slice(0, max) : fallback;
}

function ensureTasks(db) {
  if (!Array.isArray(db.mcpTasks)) db.mcpTasks = [];
  return db.mcpTasks;
}

function toolDefinitions() {
  return [
    {
      name: 'get_project_status',
      description: 'Get the shared Saarthi AI project identity and task-board summary.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'list_tasks',
      description: 'List shared Saarthi AI team tasks. Optionally filter by status or assignee. Use this to see what the human, ChatGPT, or Claude owns.',
      inputSchema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: [...TASK_STATUSES] },
          assigned_to: { type: 'string', description: 'Filter by owner, e.g. human, ChatGPT, or Claude.' },
          limit: { type: 'integer', minimum: 1, maximum: 100 }
        },
        additionalProperties: false
      }
    },
    {
      name: 'create_task',
      description: 'Create a shared task for the Saarthi AI team. Assign it to human, ChatGPT, Claude, or another named teammate.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 160 },
          description: { type: 'string', maxLength: 4000 },
          assigned_to: { type: 'string', maxLength: 60 },
          status: { type: 'string', enum: [...TASK_STATUSES] }
        },
        required: ['title'],
        additionalProperties: false
      }
    },
    {
      name: 'update_task',
      description: 'Update a shared task status, owner, title, description, or add a progress comment. Only provide fields that should change.',
      inputSchema: {
        type: 'object',
        properties: {
          task_id: { type: 'string', minLength: 1, maxLength: 80 },
          title: { type: 'string', minLength: 1, maxLength: 160 },
          description: { type: 'string', maxLength: 4000 },
          assigned_to: { type: 'string', maxLength: 60 },
          status: { type: 'string', enum: [...TASK_STATUSES] },
          comment: { type: 'string', maxLength: 1000 }
        },
        required: ['task_id'],
        additionalProperties: false
      }
    }
  ];
}

function callTool(name, args, context) {
  const { db, saveDb } = context;
  const tasks = ensureTasks(db);
  if (name === 'get_project_status') {
    const counts = Object.fromEntries([...TASK_STATUSES].map(status => [status, tasks.filter(task => task.status === status).length]));
    return { project: 'Saarthi AI', repository: 'dg776102-max/SaarthiAI', branch: 'main', task_count: tasks.length, tasks_by_status: counts };
  }
  if (name === 'list_tasks') {
    const status = args.status;
    const assignedTo = cleanText(args.assigned_to, 60).toLowerCase();
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 50));
    const found = tasks.filter(task => (!status || task.status === status) &&
      (!assignedTo || task.assignedTo.toLowerCase() === assignedTo))
      .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
    return { tasks: found, total: found.length };
  }
  if (name === 'create_task') {
    const title = cleanText(args.title, 160);
    if (!title) throw new Error('title is required.');
    if (tasks.length >= 500) throw new Error('The shared task board is full (500 tasks).');
    const now = Date.now();
    const task = {
      id: crypto.randomUUID(),
      title,
      description: cleanText(args.description, 4000),
      assignedTo: cleanText(args.assigned_to, 60, 'unassigned') || 'unassigned',
      status: TASK_STATUSES.has(args.status) ? args.status : 'todo',
      comments: [],
      createdAt: now,
      updatedAt: now
    };
    tasks.push(task);
    saveDb();
    return task;
  }
  if (name === 'update_task') {
    const id = cleanText(args.task_id, 80);
    const task = tasks.find(item => item.id === id);
    if (!task) throw new Error('Task not found.');
    if (Object.prototype.hasOwnProperty.call(args, 'title')) {
      const title = cleanText(args.title, 160);
      if (!title) throw new Error('title cannot be empty.');
      task.title = title;
    }
    if (Object.prototype.hasOwnProperty.call(args, 'description')) task.description = cleanText(args.description, 4000);
    if (Object.prototype.hasOwnProperty.call(args, 'assigned_to')) task.assignedTo = cleanText(args.assigned_to, 60, 'unassigned') || 'unassigned';
    if (Object.prototype.hasOwnProperty.call(args, 'status')) {
      if (!TASK_STATUSES.has(args.status)) throw new Error('Invalid task status.');
      task.status = args.status;
    }
    if (Object.prototype.hasOwnProperty.call(args, 'comment')) {
      const comment = cleanText(args.comment, 1000);
      if (comment) {
        task.comments.push({ text: comment, at: Date.now() });
        if (task.comments.length > 30) task.comments.splice(0, task.comments.length - 30);
      }
    }
    task.updatedAt = Date.now();
    saveDb();
    return task;
  }
  throw new Error('Unknown tool: ' + name);
}

function handleMessage(message, context) {
  if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return errorResponse(message && message.id, -32600, 'Invalid Request');
  }
  const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
  const id = message.id;

  if (message.method === 'notifications/initialized' || message.method === 'notifications/cancelled' || message.method === 'notifications/progress') {
    return null;
  }
  if (message.method === 'initialize') {
    const requested = message.params && message.params.protocolVersion;
    const protocolVersion = PROTOCOL_VERSIONS.has(requested) ? requested : '2025-06-18';
    return resultResponse(id, {
      protocolVersion,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'saarthi-ai-team', title: 'Saarthi AI Team Workspace', version: '1.0.0' },
      instructions: 'Shared task board for the Saarthi AI project. Use list_tasks before creating duplicate work; keep ownership and progress updated.'
    });
  }
  if (message.method === 'ping') return resultResponse(id, {});
  if (message.method === 'tools/list') return resultResponse(id, { tools: toolDefinitions() });
  if (message.method === 'tools/call') {
    const params = message.params || {};
    if (typeof params.name !== 'string' || !params.arguments || typeof params.arguments !== 'object' || Array.isArray(params.arguments)) {
      return errorResponse(id, -32602, 'tools/call requires a tool name and an arguments object.');
    }
    try {
      const value = callTool(params.name, params.arguments, context);
      return resultResponse(id, { content: [{ type: 'text', text: taskText(value) }], structuredContent: value, isError: false });
    } catch (error) {
      return resultResponse(id, { content: [{ type: 'text', text: String(error.message || 'Tool failed.') }], isError: true });
    }
  }
  return errorResponse(id, -32601, 'Method not found: ' + message.method);
}

function authorized(req, token) {
  const header = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || !token) return false;
  const actual = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function sendJson(res, status, value, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(value === undefined ? '' : JSON.stringify(value));
}

async function handle(req, res, body, context) {
  const token = String(process.env.SAARTHI_MCP_TOKEN || '').trim();
  if (!token) return sendJson(res, 503, { error: 'MCP is not configured. Set SAARTHI_MCP_TOKEN on the server.' });
  if (!authorized(req, token)) return sendJson(res, 401, { error: 'Unauthorized.' }, { 'WWW-Authenticate': 'Bearer' });
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'MCP uses POST requests.' }, { Allow: 'POST' });
  const contentType = String(req.headers['content-type'] || '');
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) return sendJson(res, 415, { error: 'Content-Type must be application/json.' });
  const accept = String(req.headers.accept || '');
  if (accept && !accept.includes('application/json') && !accept.includes('text/event-stream')) {
    return sendJson(res, 406, { error: 'Accept must include application/json or text/event-stream.' });
  }

  const messages = Array.isArray(body) ? body : [body];
  if (!messages.length || messages.length > 20) return sendJson(res, 400, { error: 'A batch must contain between 1 and 20 messages.' });
  const responses = messages.map(message => handleMessage(message, context)).filter(Boolean);
  if (!responses.length) return sendJson(res, 202);
  return sendJson(res, 200, Array.isArray(body) ? responses : responses[0]);
}

module.exports = { handle, handleMessage, callTool, toolDefinitions };
