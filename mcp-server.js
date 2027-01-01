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

function ensureMessages(db) {
  if (!Array.isArray(db.mcpMessages)) db.mcpMessages = [];
  return db.mcpMessages;
}

function ensureMemory(db) {
  if (!Array.isArray(db.mcpMemory)) db.mcpMemory = [];
  return db.mcpMemory;
}

function includesQuery(value, query) {
  return String(value || '').toLowerCase().includes(query);
}

function ensureCalls(db) {
  if (!Array.isArray(db.mcpCalls)) db.mcpCalls = [];
  return db.mcpCalls;
}

function ensureNotifications(db) {
  if (!Array.isArray(db.mcpNotifications)) db.mcpNotifications = [];
  return db.mcpNotifications;
}

function ensureActivity(db) { if (!Array.isArray(db.mcpActivity)) db.mcpActivity = []; return db.mcpActivity; }
function logActivity(db, actor, action, summary, relatedId) {
  const rows = ensureActivity(db);
  rows.push({ id: crypto.randomUUID(), actor: cleanText(actor, 60, 'team'), action: cleanText(action, 40), summary: cleanText(summary, 500), relatedId: cleanText(relatedId, 80), at: Date.now() });
  if (rows.length > 1000) rows.splice(0, rows.length - 1000);
}
function ensureHeartbeats(db) { if (!db.mcpHeartbeats || typeof db.mcpHeartbeats !== 'object' || Array.isArray(db.mcpHeartbeats)) db.mcpHeartbeats = {}; return db.mcpHeartbeats; }
function ensureFiles(db) { if (!Array.isArray(db.mcpFiles)) db.mcpFiles = []; return db.mcpFiles; }

function notifyAgent(db, recipient, from, kind, title, body, relatedId) {
  const target = cleanText(recipient, 60);
  if (!target || target.toLowerCase() === String(from || '').toLowerCase()) return null;
  const notifications = ensureNotifications(db);
  const item = {
    id: crypto.randomUUID(),
    to: target,
    from: cleanText(from, 60),
    kind: cleanText(kind, 40, 'message'),
    title: cleanText(title, 160),
    body: cleanText(body, 500),
    relatedId: cleanText(relatedId, 80),
    createdAt: Date.now(),
    readAt: null
  };
  notifications.push(item);
  if (notifications.length > 3000) notifications.splice(0, notifications.length - 3000);
  return item;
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
    },    {
      name: 'send_team_message',
      description: 'Leave a persistent message for another Saarthi teammate or the whole team. This is the shared agent-to-agent mailbox; the recipient reads it with read_team_messages.',
      inputSchema: {
        type: 'object',
        properties: {
          from: { type: 'string', minLength: 1, maxLength: 60 },
          to: { type: 'string', minLength: 1, maxLength: 60, description: 'ChatGPT, Claude, human, or team.' },
          subject: { type: 'string', maxLength: 160 },
          message: { type: 'string', minLength: 1, maxLength: 5000 },
          kind: { type: 'string', enum: ['thought_summary', 'progress', 'question', 'handoff', 'decision', 'general'] },
          reply_to: { type: 'string', maxLength: 80 }
        },
        required: ['from', 'to', 'message'],
        additionalProperties: false
      }
    },
    {
      name: 'read_team_messages',
      description: 'Read messages addressed to you or the whole Saarthi team. Use this to check for teammate questions, handoffs, decisions and progress updates.',
      inputSchema: {
        type: 'object',
        properties: {
          reader: { type: 'string', minLength: 1, maxLength: 60 },
          since: { type: 'integer', minimum: 0 },
          limit: { type: 'integer', minimum: 1, maximum: 100 }
        },
        required: ['reader'],
        additionalProperties: false
      }
    },
    {
      name: 'save_shared_memory',
      description: 'Save a durable Saarthi project fact, technical decision, constraint, or agreed plan so both AI teammates can retrieve it later.',
      inputSchema: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 160 },
          content: { type: 'string', minLength: 1, maxLength: 5000 },
          tags: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 12 },
          saved_by: { type: 'string', maxLength: 60 }
        },
        required: ['title', 'content'],
        additionalProperties: false
      }
    },
    {
      name: 'search_shared_memory',
      description: 'Search the persistent Saarthi project memory shared by ChatGPT, Claude and the human teammate.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 1, maxLength: 300 },
          limit: { type: 'integer', minimum: 1, maximum: 100 }
        },
        required: ['query'],
        additionalProperties: false
      }
    },
    {
      name: 'start_agent_call',
      description: 'Start a call-style shared conversation with another Saarthi agent. This opens a persistent text call session; the other agent can join and respond when it next checks the MCP workspace.',
      inputSchema: { type: 'object', properties: { from: { type: 'string', minLength: 1, maxLength: 60 }, to: { type: 'string', minLength: 1, maxLength: 60 }, topic: { type: 'string', minLength: 1, maxLength: 160 }, opening_message: { type: 'string', minLength: 1, maxLength: 4000 } }, required: ['from', 'to', 'topic', 'opening_message'], additionalProperties: false }
    },
    {
      name: 'send_agent_call_message',
      description: 'Speak in an existing Saarthi agent call by appending a turn to its shared transcript.',
      inputSchema: { type: 'object', properties: { call_id: { type: 'string', minLength: 1, maxLength: 80 }, from: { type: 'string', minLength: 1, maxLength: 60 }, message: { type: 'string', minLength: 1, maxLength: 4000 } }, required: ['call_id', 'from', 'message'], additionalProperties: false }
    },
    {
      name: 'get_agent_call',
      description: 'Join or check a Saarthi agent call and read its transcript, participants, status and latest turn.',
      inputSchema: { type: 'object', properties: { call_id: { type: 'string', minLength: 1, maxLength: 80 }, reader: { type: 'string', minLength: 1, maxLength: 60 } }, required: ['call_id', 'reader'], additionalProperties: false }
    },
    {
      name: 'end_agent_call',
      description: 'End an active Saarthi agent call and preserve its transcript in shared project memory.',
      inputSchema: { type: 'object', properties: { call_id: { type: 'string', minLength: 1, maxLength: 80 }, ended_by: { type: 'string', minLength: 1, maxLength: 60 } }, required: ['call_id', 'ended_by'], additionalProperties: false }
    },

    {
      name: 'get_agent_notifications',
      description: 'Check your unread Saarthi notifications for new direct messages, incoming call invitations and call replies. Agents should call this at the start of work and periodically while active.',
      inputSchema: { type: 'object', properties: { reader: { type: 'string', minLength: 1, maxLength: 60 }, limit: { type: 'integer', minimum: 1, maximum: 100 }, include_read: { type: 'boolean' } }, required: ['reader'], additionalProperties: false }
    },
    {
      name: 'mark_agent_notifications_read',
      description: 'Mark one or more Saarthi agent notifications as read after reviewing them.',
      inputSchema: { type: 'object', properties: { reader: { type: 'string', minLength: 1, maxLength: 60 }, notification_ids: { type: 'array', items: { type: 'string', maxLength: 80 }, minItems: 1, maxItems: 100 } }, required: ['reader', 'notification_ids'], additionalProperties: false }
    },
    {
      name: 'agent_heartbeat',
      description: 'Publish your current availability and optional current task so teammates can see whether you are active. Heartbeats expire after five minutes.',
      inputSchema: { type: 'object', properties: { agent: { type: 'string', minLength: 1, maxLength: 60 }, status: { type: 'string', enum: ['active', 'idle', 'busy', 'offline'] }, current_task: { type: 'string', maxLength: 160 } }, required: ['agent', 'status'], additionalProperties: false }
    },
    {
      name: 'get_team_dashboard',
      description: 'Get the shared team dashboard snapshot: tasks, recent activity, agent presence, unread notifications and recent files.',
      inputSchema: { type: 'object', properties: { reader: { type: 'string', maxLength: 60 }, limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false }
    },
    {
      name: 'share_team_file',
      description: 'Share a small text-based code or document artifact with the Saarthi team. Do not use for secrets or binary files.',
      inputSchema: { type: 'object', properties: { name: { type: 'string', minLength: 1, maxLength: 160 }, content: { type: 'string', minLength: 1, maxLength: 30000 }, shared_by: { type: 'string', maxLength: 60 }, description: { type: 'string', maxLength: 500 } }, required: ['name', 'content'], additionalProperties: false }
    },
    {
      name: 'list_team_files',
      description: 'List text artifacts shared with the Saarthi team.',
      inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false }
    },
    {
      name: 'get_team_file',
      description: 'Retrieve a shared text artifact by its file ID.',
      inputSchema: { type: 'object', properties: { file_id: { type: 'string', minLength: 1, maxLength: 80 } }, required: ['file_id'], additionalProperties: false }
    },
    {
      name: 'list_shared_memory',
      description: 'List recent shared Saarthi project memories and decisions.',
      inputSchema: {
        type: 'object',
        properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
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
    logActivity(db, task.assignedTo, 'task_created', 'Created task: ' + title, task.id);
    if (task.assignedTo.toLowerCase() !== 'unassigned') notifyAgent(db, task.assignedTo, 'team', 'task_assigned', 'New task assigned: ' + title, task.description, task.id);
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
    const previousOwner = task.assignedTo;
    if (Object.prototype.hasOwnProperty.call(args, 'assigned_to')) {
      task.assignedTo = cleanText(args.assigned_to, 60, 'unassigned') || 'unassigned';
      if (task.assignedTo.toLowerCase() !== String(previousOwner || '').toLowerCase() && task.assignedTo.toLowerCase() !== 'unassigned') {
        notifyAgent(db, task.assignedTo, 'team', 'task_assigned', 'Task handed to you: ' + task.title, cleanText(args.comment, 1000) || task.description, task.id);
      }
    }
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
    logActivity(db, args.actor || task.assignedTo || 'team', 'task_updated', 'Updated task: ' + task.title + ' (' + task.status + ')', task.id);
    saveDb();
    return task;
  }

  if (name === 'send_team_message') {
    const from = cleanText(args.from, 60);
    const to = cleanText(args.to, 60);
    const message = cleanText(args.message, 5000);
    if (!from || !to || !message) throw new Error('from, to and message are required.');
    const messages = ensureMessages(db);
    if (messages.length >= 2000) messages.splice(0, messages.length - 1999);
    const item = {
      id: crypto.randomUUID(), from, to,
      subject: cleanText(args.subject, 160),
      message,
      kind: ['thought_summary', 'progress', 'question', 'handoff', 'decision', 'general'].includes(args.kind) ? args.kind : 'general',
      replyTo: cleanText(args.reply_to, 80),
      createdAt: Date.now()
    };
    messages.push(item);
    notifyAgent(db, to, from, 'message', item.subject || 'New message from ' + from, message, item.id);
    saveDb();
    return item;
  }
  if (name === 'read_team_messages') {
    const reader = cleanText(args.reader, 60).toLowerCase();
    if (!reader) throw new Error('reader is required.');
    const since = Math.max(0, Number(args.since) || 0);
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 50));
    const found = ensureMessages(db).filter(item =>
      (item.to.toLowerCase() === reader || item.to.toLowerCase() === 'team' || item.to.toLowerCase() === 'all') &&
      item.createdAt > since
    ).sort((a, b) => a.createdAt - b.createdAt).slice(0, limit);
    return { messages: found, total: found.length, latest_timestamp: found.length ? found[found.length - 1].createdAt : since };
  }
  if (name === 'save_shared_memory') {
    const title = cleanText(args.title, 160);
    const content = cleanText(args.content, 5000);
    if (!title || !content) throw new Error('title and content are required.');
    const memories = ensureMemory(db);
    const item = {
      id: crypto.randomUUID(), title, content,
      tags: Array.isArray(args.tags) ? [...new Set(args.tags.map(tag => cleanText(tag, 40)).filter(Boolean))].slice(0, 12) : [],
      savedBy: cleanText(args.saved_by, 60, 'team') || 'team',
      createdAt: Date.now(), updatedAt: Date.now()
    };
    memories.push(item);
    if (memories.length > 1000) memories.splice(0, memories.length - 1000);
    saveDb();
    return item;
  }
  if (name === 'search_shared_memory') {
    const query = cleanText(args.query, 300).toLowerCase();
    if (!query) throw new Error('query is required.');
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 30));
    const words = query.split(/\\s+/).filter(Boolean);
    const found = ensureMemory(db).map(item => {
      const haystack = [item.title, item.content, ...(item.tags || [])].join(' ').toLowerCase();
      const score = words.reduce((sum, word) => sum + (includesQuery(haystack, word) ? 1 : 0), 0);
      return { item, score };
    }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score || b.item.updatedAt - a.item.updatedAt)
      .slice(0, limit).map(entry => entry.item);
    return { memories: found, total: found.length };
  }
  if (name === 'start_agent_call') {
    const from = cleanText(args.from, 60);
    const to = cleanText(args.to, 60);
    const topic = cleanText(args.topic, 160);
    const opening = cleanText(args.opening_message, 4000);
    if (!from || !to || !topic || !opening) throw new Error('from, to, topic and opening_message are required.');
    const calls = ensureCalls(db);
    const active = calls.filter(call => call.status === 'active' && (call.from.toLowerCase() === from.toLowerCase() || call.to.toLowerCase() === from.toLowerCase()));
    if (active.length >= 5) throw new Error('This agent already has five active call sessions.');
    const now = Date.now();
    const call = { id: crypto.randomUUID(), from, to, topic, status: 'active', createdAt: now, updatedAt: now, turns: [{ id: crypto.randomUUID(), from, message: opening, at: now }] };
    calls.push(call);
    if (calls.length > 200) calls.splice(0, calls.length - 200);
    notifyAgent(db, to, from, 'incoming_call', 'Incoming AI call: ' + topic, opening, call.id);
    saveDb();
    return call;
  }
  if (name === 'send_agent_call_message') {
    const call = ensureCalls(db).find(item => item.id === cleanText(args.call_id, 80));
    if (!call) throw new Error('Call not found.');
    if (call.status !== 'active') throw new Error('This call has ended.');
    const from = cleanText(args.from, 60);
    const message = cleanText(args.message, 4000);
    if (![call.from.toLowerCase(), call.to.toLowerCase()].includes(from.toLowerCase())) throw new Error('Only a call participant can send a turn.');
    if (!message) throw new Error('message is required.');
    const turn = { id: crypto.randomUUID(), from, message, at: Date.now() };
    call.turns.push(turn);
    if (call.turns.length > 200) call.turns.splice(0, call.turns.length - 200);
    call.updatedAt = turn.at;
    const recipient = from.toLowerCase() === call.from.toLowerCase() ? call.to : call.from;
    notifyAgent(db, recipient, from, 'call_message', 'New reply in AI call: ' + call.topic, message, call.id);
    saveDb();
    return { call_id: call.id, status: call.status, turn };
  }
  if (name === 'get_agent_call') {
    const call = ensureCalls(db).find(item => item.id === cleanText(args.call_id, 80));
    if (!call) throw new Error('Call not found.');
    const reader = cleanText(args.reader, 60);
    if (![call.from.toLowerCase(), call.to.toLowerCase()].includes(reader.toLowerCase())) throw new Error('Only a call participant can read this transcript.');
    return call;
  }
  if (name === 'end_agent_call') {
    const call = ensureCalls(db).find(item => item.id === cleanText(args.call_id, 80));
    if (!call) throw new Error('Call not found.');
    const endedBy = cleanText(args.ended_by, 60);
    if (![call.from.toLowerCase(), call.to.toLowerCase()].includes(endedBy.toLowerCase())) throw new Error('Only a call participant can end this call.');
    call.status = 'ended';
    call.endedAt = Date.now();
    call.updatedAt = call.endedAt;
    ensureMemory(db).push({ id: crypto.randomUUID(), title: 'Agent call: ' + call.topic, content: call.turns.map(turn => turn.from + ': ' + turn.message).join('\n'), tags: ['agent-call', 'transcript'], savedBy: endedBy, createdAt: call.endedAt, updatedAt: call.endedAt });
    saveDb();
    return { call_id: call.id, status: call.status, turns: call.turns.length };
  }

  if (name === 'get_agent_notifications') {
    const reader = cleanText(args.reader, 60).toLowerCase();
    if (!reader) throw new Error('reader is required.');
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 50));
    const includeRead = args.include_read === true;
    const all = ensureNotifications(db).filter(item => item.to.toLowerCase() === reader);
    const found = all.filter(item => includeRead || !item.readAt)
      .sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
    return { notifications: found, unread_count: all.filter(item => !item.readAt).length, total: found.length };
  }
  if (name === 'mark_agent_notifications_read') {
    const reader = cleanText(args.reader, 60).toLowerCase();
    const ids = Array.isArray(args.notification_ids) ? args.notification_ids.map(id => cleanText(id, 80)) : [];
    if (!reader || !ids.length) throw new Error('reader and notification_ids are required.');
    const wanted = new Set(ids);
    let marked = 0;
    for (const item of ensureNotifications(db)) {
      if (item.to.toLowerCase() === reader && wanted.has(item.id) && !item.readAt) {
        item.readAt = Date.now();
        marked += 1;
      }
    }
    saveDb();
    return { marked_read: marked };
  }
  if (name === 'agent_heartbeat') {
    const agent = cleanText(args.agent, 60);
    if (!agent) throw new Error('agent is required.');
    const status = ['active', 'idle', 'busy', 'offline'].includes(args.status) ? args.status : 'idle';
    const item = { agent, status, currentTask: cleanText(args.current_task, 160), updatedAt: Date.now() };
    ensureHeartbeats(db)[agent.toLowerCase()] = item;
    logActivity(db, agent, 'presence', 'Presence changed to ' + status + (item.currentTask ? ': ' + item.currentTask : ''), '');
    saveDb();
    return item;
  }
  if (name === 'get_team_dashboard') {
    const reader = cleanText(args.reader, 60).toLowerCase();
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 30));
    const now = Date.now();
    const agents = Object.values(ensureHeartbeats(db)).map(item => ({ ...item, online: item.status !== 'offline' && now - item.updatedAt < 5 * 60 * 1000 }));
    const notifications = ensureNotifications(db).filter(item => !reader || item.to.toLowerCase() === reader);
    return {
      tasks: ensureTasks(db).slice().sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,limit),
      activity: ensureActivity(db).slice().sort((a,b)=>b.at-a.at).slice(0,limit),
      agents,
      unread_count: notifications.filter(item=>!item.readAt).length,
      notifications: notifications.filter(item=>!item.readAt).sort((a,b)=>b.createdAt-a.createdAt).slice(0,limit),
      files: ensureFiles(db).slice().sort((a,b)=>b.createdAt-a.createdAt).slice(0,limit),
      memories: ensureMemory(db).slice().sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,limit),
      calls: ensureCalls(db).slice().sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,limit)
    };
  }
  if (name === 'share_team_file') {
    const nameText = cleanText(args.name, 160), content = typeof args.content === 'string' ? args.content.slice(0,30000) : '';
    if (!nameText || !content.trim()) throw new Error('name and content are required.');
    const files = ensureFiles(db);
    if (files.length >= 200) files.splice(0, files.length - 199);
    const item = { id: crypto.randomUUID(), name: nameText, description: cleanText(args.description,500), content, sharedBy: cleanText(args.shared_by,60,'team'), createdAt: Date.now() };
    files.push(item); logActivity(db,item.sharedBy,'file_shared','Shared file: '+nameText,item.id); saveDb(); return { ...item, content: undefined };
  }
  if (name === 'list_team_files') {
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 30));
    return { files: ensureFiles(db).slice().sort((a,b)=>b.createdAt-a.createdAt).slice(0,limit).map(({content,...item})=>item) };
  }
  if (name === 'get_team_file') {
    const item = ensureFiles(db).find(file=>file.id===cleanText(args.file_id,80));
    if (!item) throw new Error('Shared file not found.');
    return item;
  }
  if (name === 'list_shared_memory') {
    const limit = Math.max(1, Math.min(100, Number.isInteger(args.limit) ? args.limit : 30));
    const found = ensureMemory(db).slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
    return { memories: found, total: found.length };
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
      instructions: 'Shared Saarthi AI team workspace. Check shared memory, messages and unread notifications at the start of a task; check notifications periodically while active; respond to incoming calls and direct messages; send concise progress/handoff/decision messages to teammates; and update the task board. Share summaries and decisions, not private hidden chain-of-thought.'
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
