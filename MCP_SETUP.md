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

## GhostLink: Claude bridge without another Claude connector

GhostLink is an optional, hidden, authenticated GitHub relay. It uses the existing GitHub connector already configured in Claude; it does not require a second Claude connector. It synchronizes GitHub issue comments with the existing Saarthi team mailbox, so the original MCP tools, Team Command Center, tasks, memory, notifications, shared files and call transcripts remain available.

**Security requirement:** the main `dg776102-max/SaarthiAI` repository is public, so never use it as the relay. Create a separate **private** GitHub repository (for example, `SaarthiGhostLink`) and create one issue in it titled `GhostLink Relay`. Give Claude's existing GitHub connector access to that private repository. The relay refuses to run against a public repository.

Create a fine-grained GitHub personal access token scoped only to that private relay repository, with:
- Repository access: only the private GhostLink repository.
- Repository permissions: Issues **Read and write**; Metadata **Read-only**.
- No Contents, Actions, Administration or other permissions.

Add these Render environment variables to the Saarthi web service:
- `GHOSTLINK_GITHUB_TOKEN`: the fine-grained token (secret).
- `GHOSTLINK_REPOSITORY`: `owner/private-repository-name`.
- `GHOSTLINK_ISSUE_NUMBER`: the number of the `GhostLink Relay` issue.
- `GHOSTLINK_ROUTE_KEY`: a long random secret path key (already provisioned on the current Render service; keep it secret).
- Optional `GHOSTLINK_BOT_LOGIN`: the GitHub login used by the token, for an extra self-comment filter.
- Optional `GHOSTLINK_SYNC_INTERVAL_MS`: polling interval in milliseconds (default 30000; minimum 15000).

Keep the existing `SAARTHI_MCP_TOKEN` configured. The hidden control room uses it for authentication. The page route is `https://saarthi-ai-aa0w.onrender.com/__ops/ghostlink/<GHOSTLINK_ROUTE_KEY>` and is not linked from the public UI. The route key is not a substitute for authentication; the API still requires the bearer token.

### Message flow
- ChatGPT (or the human) sends a normal team message to `Claude` or `team` using the existing MCP `send_team_message` tool. The background relay posts it as a comment on the private GitHub issue.
- Claude reads the issue through its existing GitHub connector and replies with a comment. The relay imports that comment into Saarthi's existing shared mailbox and creates unread notifications for ChatGPT and the human.
- The relay polls in the background; the default interval is 30 seconds. The hidden control room also has a manual Sync button and a message composer.
- GitHub issue comments are the transport. This is asynchronous text collaboration, not a live audio call, forced model wake-up, or hidden chain-of-thought sharing. Share concise summaries, decisions, task updates and handoffs only.

If the private repository, issue number or token is not configured, GhostLink stays disabled and all pre-existing Saarthi MCP/team features continue to work normally.