import dotenv from 'dotenv';
dotenv.config({ path: 'keys.env', quiet: true });
// keys.env stores the API key as "key=..." — remap to what ADK expects
if (process.env['key']) {
  process.env['GEMINI_API_KEY'] = process.env['key'];
}

import {
  LlmAgent,
  FunctionTool,
  InMemoryRunner,
  isFinalResponse,
  stringifyContent,
  setLogLevel,
  LogLevel,
} from '@google/adk';
import { z } from 'zod';
import fs from 'fs';
import readline from 'readline';

const verbose = process.argv.includes('--verbose');

// Suppress ADK's internal INFO/DEBUG logging unless --verbose is passed
setLogLevel(verbose ? LogLevel.DEBUG : LogLevel.ERROR);

// Detect whether the terminal can render Unicode emoji.
// On macOS/Linux this is almost always true; on Windows only modern terminals
// (Windows Terminal, VS Code, ConEmu) set the markers below.
function termSupportsUnicode(): boolean {
  if (process.platform !== 'win32') return true;
  return !!(
    process.env['WT_SESSION'] ||      // Windows Terminal
    process.env['TERM_PROGRAM'] ||    // VS Code integrated terminal, Hyper, etc.
    process.env['ConEmuANSI']         // ConEmu / cmder
  );
}
const PROMPT = termSupportsUnicode() ? '📝 ' : '> ';

// ---------------------------------------------------------------------------
// State + persistence
// ---------------------------------------------------------------------------

type TodoItem = { task: string; status: 'open' | 'done' };
let todos: TodoItem[] = [];
const TODO_FILE = 'todos.json';

function loadTodos(): void {
  if (fs.existsSync(TODO_FILE)) {
    todos = JSON.parse(fs.readFileSync(TODO_FILE, 'utf-8')) as TodoItem[];
  }
}

function saveTodos(): void {
  fs.writeFileSync(TODO_FILE, JSON.stringify(todos, null, 2));
}

loadTodos();

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const addTodo = new FunctionTool({
  name: 'add_todo',
  description: 'Adds a new item to the to-do list. Returns an error message if the item already exists.',
  parameters: z.object({
    item: z.string().describe('The exact text of the to-do item to add'),
  }),
  execute: async ({ item }) => {
    const trimmed = item.trim();
    if (!trimmed) return 'Error: task cannot be empty.';
    if (todos.some(t => t.task.toLowerCase() === trimmed.toLowerCase())) {
      return `Error: '${trimmed}' already exists on your list.`;
    }
    todos.push({ task: trimmed, status: 'open' });
    saveTodos();
    return `Added '${trimmed}'.`;
  },
});

const completeTodo = new FunctionTool({
  name: 'complete_todo',
  description: 'Marks an existing to-do item as done. Uses exact string match.',
  parameters: z.object({
    item: z.string().describe('The exact text of the item to mark as done'),
  }),
  execute: async ({ item }) => {
    const todo = todos.find(t => t.task === item);
    if (!todo) return `Error: '${item}' was not found on your list.`;
    if (todo.status === 'done') return `'${item}' is already done.`;
    todo.status = 'done';
    saveTodos();
    return `Marked '${item}' as done.`;
  },
});

const listTodos = new FunctionTool({
  name: 'list_todos',
  description:
    'Returns the raw JSON array of to-do items. Use only when the user asks for JSON or raw data.',
  parameters: z.object({}),
  execute: async () => JSON.stringify(todos),
});

const formatList = new FunctionTool({
  name: 'format_list',
  description:
    'Returns a pre-formatted string of the to-do list. Copy this string into your response exactly as returned — do not reformat, add bullets, or add dashes.',
  parameters: z.object({}),
  execute: async () => {
    if (todos.length === 0) return 'Your list is empty.';
    return [...todos]
      .sort((a, b) => (a.status === b.status ? 0 : a.status === 'open' ? -1 : 1))
      .map(t => `[${t.status === 'done' ? 'x' : ' '}] ${t.task}`)
      .join('\n');
  },
});

// ---------------------------------------------------------------------------
// Agent
// ---------------------------------------------------------------------------

export const rootAgent = new LlmAgent({
  name: 'TodoAgent',
  model: 'gemini-3.1-flash-lite',
  description: 'A to-do list manager that uses tools to add, complete, and display tasks.',
  instruction: `You are a to-do list assistant. On every turn, call at least one tool immediately — do not introduce yourself, greet the user, or describe what you are about to do.

Action rules:
- User wants to add items → call add_todo once per item, then report results
- User says they finished/completed/bought something → call list_todos first to find the exact item name, then call complete_todo with that exact text, then report
- User asks to see the list → call format_list, then paste its exact return value into your reply with no changes — no dashes, no bullets, no extra formatting
- User asks for JSON or raw data → call list_todos and display it

complete_todo requires an EXACT string match. Always look up the list first if the user's wording might differ from how the item was originally added. If you are highly confident in the match (e.g. "milk" clearly maps to "Buy Milk"), complete it directly. If you are only somewhat confident, confirm with the user before calling complete_todo.

Always reply with a text message after every user input — never produce a silent response. If a tool returns an error, relay it to the user.`,
  tools: [addTodo, completeTodo, listTodos, formatList],
});

// ---------------------------------------------------------------------------
// CLI loop
// ---------------------------------------------------------------------------

async function main() {
  const runner = new InMemoryRunner({ agent: rootAgent, appName: 'todo-agent' });
  const session = await runner.sessionService.createSession({
    appName: 'todo-agent',
    userId: 'user',
  });

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  // Wraps rl.question; returns null if readline is already closed or closes mid-wait
  const ask = (prompt: string) =>
    new Promise<string | null>(resolve => {
      try {
        const onClose = () => resolve(null);
        rl.once('close', onClose);
        rl.question(prompt, answer => {
          rl.removeListener('close', onClose);
          resolve(answer);
        });
      } catch {
        resolve(null);
      }
    });

  console.log('Agentic To-do List Manager  |  type "exit" to quit\n');

  while (true) {
    const input = await ask(PROMPT);
    if (input === null || input.trim().toLowerCase() === 'exit') {
      rl.close();
      break;
    }
    if (!input.trim()) continue;

    for await (const event of runner.runAsync({
      userId: 'user',
      sessionId: session.id,
      newMessage: { role: 'user', parts: [{ text: input }] },
    })) {
      if (verbose) {
        process.stderr.write('[verbose] ' + JSON.stringify(event) + '\n');
      }
      if (isFinalResponse(event)) {
        console.log('\n' + stringifyContent(event) + '\n');
      }
    }
  }
}

main().catch(console.error);
