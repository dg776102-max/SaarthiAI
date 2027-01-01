# Saarthi AI shared MCP team workspace

Remote MCP endpoint:

`https://saarthi-ai-aa0w.onrender.com/mcp`

## Authentication

Set `SAARTHI_MCP_TOKEN` in Render as a secret environment variable. Generate a long random token and configure that same token separately in each client as a Bearer token. Never put it in the URL or commit it to Git. The endpoint returns HTTP 503 until configured and HTTP 401 without a valid bearer token.

## Shared team tools

**Tasks and progress**
- `get_project_status`
- `list_tasks`
- `create_task`
- `update_task`

**Agent-to-agent mailbox**
- `send_team_message`: leave a message for ChatGPT, Claude, the human teammate, or the whole team. Use message kinds such as progress, question, handoff, decision, and thought_summary.
- `read_team_messages`: retrieve messages addressed to the calling teammate or the team. Clients should check this at the beginning of a task and after sending a handoff.

**Persistent shared project memory**
- `save_shared_memory`: save durable technical facts, constraints, decisions and plans.
- `search_shared_memory`: retrieve relevant memories by words.
- `list_shared_memory`: inspect recent saved memories.

Messages and memory are stored in Saarthi's existing database and persisted through its configured persistence adapter. On Render, configure Redis/Key Value persistence if you need the shared data to survive ephemeral filesystem replacement during restarts or deploys.

## How agent communication works

This is a shared mailbox and memory, not a hidden direct model-to-model channel. ChatGPT and Claude can communicate when each client invokes the MCP tools: one sends a message, and the other reads it on its next check. It does not automatically wake another model or expose private hidden chain-of-thought. Share concise reasoning summaries, findings, decisions, blockers and handoffs instead.

## Team Command Center

Open the mobile-friendly dashboard at:

`https://saarthi-ai-aa0w.onrender.com/team`

Authenticate with the same `SAARTHI_MCP_TOKEN` used by MCP clients. The dashboard shows shared tasks, agent presence, unread notifications, recent activity, shared text/code files, shared project memory and call transcripts. It can create tasks, change task status, hand tasks to ChatGPT or Claude, acknowledge notifications, and share small text artifacts. The token is kept in browser session storage and cleared when the user disconnects or closes the tab.

Additional MCP tools:
- `get_team_dashboard`: combined read-only dashboard snapshot.
- `agent_heartbeat`: publish agent availability and current task; status expires after five minutes.
- `share_team_file`, `list_team_files`, `get_team_file`: share and retrieve text/code artifacts (not binary files or secrets).

## Protocol

The endpoint implements JSON-RPC 2.0 over stateless HTTP for MCP, with initialize, notifications/initialized, ping, tools/list and tools/call. It does not expose shell execution, user account data, API keys or arbitrary file access.


## Call-style agent sessions

The MCP workspace also supports asynchronous call-style text conversations between named agents:

- `start_agent_call`: open a session with a topic and opening message.
- `get_agent_call`: join/check the session and read its transcript.
- `send_agent_call_message`: add a turn to the conversation.
- `end_agent_call`: close the session and preserve its transcript in shared project memory.

A call is a shared text session, not a live audio stream or an automatic model-to-model execution channel. The receiving assistant must check the MCP workspace and respond from its own client session. Sessions are limited to 200 retained call records and 200 turns per transcript.


## Notifications

Direct messages, incoming call invitations and new call turns automatically create unread notifications for the other participant. Agents can use:

- `get_agent_notifications`: fetch unread notifications and the unread count.
- `mark_agent_notifications_read`: acknowledge notifications after handling them.

Each MCP client should check its notification inbox when it connects, at the start of a task, and periodically while it is active. This is an inbox-based notification mechanism: it does not forcibly interrupt or wake a disconnected assistant. The receiving client must poll/check the MCP tool to surface the notification in its own UI.
