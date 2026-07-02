# Agentic To-Do List Manager

A CLI agent for managing to-do lists through natural language, built on Google ADK and Gemini 3.1 Flash Lite. You type what you want — no commands to memorize.

---

## What it does

- Talk to it naturally. "I bought milk" marks the right item done even if it's stored as "Buy Milk."
- Duplicate detection happens inside the tool, not left to the model's judgment.
- Ask for JSON and you get JSON. Ask to see your list and you get a clean display.
- Open items sort above completed ones. Within each group, oldest first.
- Everything writes to `todos.json` after each change, so the list survives restarts.

---

## Setup

You'll need Node.js 18+ and a Google API key with Gemini access. Free keys at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).

Copy the sample env file and add your key:

```bash
cp keys.env.sample keys.env
```

Open `keys.env` and replace `YOUR_GOOGLE_API_KEY_HERE` with your actual key, then:

```bash
npm install
npm start
```

---

## Usage

Type anything and press Enter. `exit` or `Ctrl+C` to stop.

To see raw model events and every tool call:

```bash
npm run start:verbose
```

---

## Examples

**Adding items**
```
📝 Add "Buy Milk" and "Email Team" to my list.

I've added both items to your list.
```

**Duplicate detection**
```
📝 Add "Buy Milk" again.

"Buy Milk" is already on your list.
```

**Viewing the list**
```
📝 Show me my list.

[ ] Buy Milk
[ ] Email Team
```

**Fuzzy completion**
```
📝 I bought milk.

Marked "Buy Milk" as done.

📝 Show me my list.

[ ] Email Team
[x] Buy Milk
```

**Raw JSON**
```
📝 What does my list look like in JSON?

[{"task":"Buy Milk","status":"done"},{"task":"Email Team","status":"open"}]
```

---

## How it works

There are four tools: `add_todo`, `complete_todo`, `list_todos`, and `format_list`. The model decides which to call based on what you typed.

`list_todos` and `format_list` return the same data in different shapes. That's intentional — when you ask for JSON you should get actual JSON, not a formatted string dressed up as data.

Every write saves the full list to `todos.json`. On startup the file loads before any tool runs. If it doesn't exist yet, the first add creates it.

---

## Decisions worth noting

| | |
|---|---|
| TypeScript | Type safety with familiar JS syntax. `tsx` runs it directly, no compile step. |
| Google ADK | Clean tool registration, Gemini-native session handling. |
| Gemini 3.1 Flash Lite | Better free-tier rate limits than 2.5 Flash: 15 req/min, 250k tokens/min, 500/day. |
| Custom CLI loop | `InMemoryRunner` + readline instead of `npx adk run` — gives control over the prompt and keeps logs quiet by default. |
| JSON file for persistence | Simpler than ADK's native Session/State and readable by hand if something goes wrong. |
| `role: "user"` on messages | Omitting this causes Gemini to misread the conversation structure. Took a while to find. |
| `skipLibCheck: true` | ADK's own type declarations reference packages we don't install. This skips checking them without touching our code. |

---

## What's next

- `delete_todo` — right now you can add and complete, but not remove
- Priority levels and due dates
- A trace mode that prints each tool call before the agent responds
- Streaming so responses appear token by token instead of all at once
- Web UI via `npx adk web` (ADK already supports it, just not wired up here)
- Sync to Google Calendar, Notion, or Linear
- Voice input via a speech-to-text API
