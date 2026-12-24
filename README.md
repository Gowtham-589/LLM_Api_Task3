# LLM API Task 3

An offline Node.js demonstration of tool calling, stateless model requests, and bounded conversation memory.

## Run

Requires Node.js 22 or later.

```powershell
npm install --no-package-lock
npm run demo
npm test
```

If PowerShell cannot find `node`, add its installation folder to the current session's PATH before running the commands:

```powershell
$env:Path = "C:\Program Files\nodejs;$env:Path"
```

## Implementation notes

- Tool definitions use strict JSON schemas. Each tool call runs concurrently, and each result preserves its `tool_call_id`; failures are returned as tool results for the model to handle.
- `statelessCall` models an API request that receives only the messages supplied to that call. `Conversation` keeps the message history explicitly and includes it with each request.
- Conversation history is token-counted with `cl100k_base`. The sliding window bounds recent history and summarizes older user turns while retaining the early fact in the demo.
- The demo uses deterministic local sample data and no API key or external LLM service.
