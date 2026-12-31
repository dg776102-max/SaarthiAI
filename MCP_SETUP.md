# Saarthi AI shared MCP endpoint

Saarthi exposes a stateless Model Context Protocol (MCP) Streamable HTTP endpoint at:

`https://saarthi-ai-aa0w.onrender.com/mcp`

## Server configuration

Set `SAARTHI_MCP_TOKEN` as a secret environment variable in Render. Use a long, randomly generated value (at least 32 bytes). Never commit the token to this repository or put it in a URL. The endpoint returns HTTP 503 until the variable is configured and HTTP 401 when the bearer token is missing or invalid.

## Connect a client

In a compatible MCP client, add a remote HTTP MCP server with:
- URL: `https://saarthi-ai-aa0w.onrender.com/mcp`
- Authentication: Bearer token
- Token: the value stored in Render as `SAARTHI_MCP_TOKEN`

The same endpoint and token can be used by both ChatGPT and Claude if their current connector setup supports remote Streamable HTTP MCP servers with bearer authentication.

## Available tools

- `get_project_status`: shared task-board summary.
- `list_tasks`: list tasks, optionally filtered by status or assignee.
- `create_task`: create and assign a task.
- `update_task`: update ownership, status, description, title, or add a progress comment.

Tasks are stored in Saarthi's existing database and follow its persistence configuration. Configure Redis/Key Value persistence if tasks must survive Render's ephemeral filesystem across restarts and deploys.

## Protocol

The endpoint implements JSON-RPC 2.0 over stateless MCP Streamable HTTP. It supports MCP initialize, notifications/initialized, ping, tools/list, and tools/call. It does not expose shell execution, account data, API keys, or arbitrary file access.
