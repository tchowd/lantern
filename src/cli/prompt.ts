import { createInterface, type Interface } from 'node:readline/promises';
import { AMBER, BOLD, CYAN, DIM, color } from './util';

let rl: Interface | null = null;

const HIDE_CURSOR = '\u001b[?25l';
const SHOW_CURSOR = '\u001b[?25h';
const CLEAR_DOWN = '\u001b[0J';

let cursorRestoreHooked = false;

function hookCursorRestore(): void {
  if (cursorRestoreHooked) return;
  cursorRestoreHooked = true;
  process.on('exit', () => {
    try {
      process.stdout.write(SHOW_CURSOR);
    } catch {
      /* ignore */
    }
  });
}

export class PromptCancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'PromptCancelled';
  }
}

export function canPrompt(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY && !process.env.CI);
}

export function closePrompts(): void {
  if (rl) {
    rl.close();
    rl = null;
  }
}

function getRl(): Interface {
  if (!rl) {
    rl = createInterface({ input: process.stdin, output: process.stdout });
  }
  return rl;
}

export async function ask(question: string, fallback?: string): Promise<string> {
  const suffix = fallback ? ` (${fallback})` : '';
  const prefix = color(CYAN, '›') + ' ';
  const answer = (await getRl().question(`${prefix}${question}${suffix}: `)).trim();
  return answer.length > 0 ? answer : (fallback ?? '');
}

/**
 * Prompt for a secret without echoing it. Each keystroke prints a `•` so the
 * user can see length feedback, but the value never appears on screen or in
 * scrollback. Ctrl+C rejects with PromptCancelled. Falls back to a plain
 * readline question when stdin is not a raw-capable TTY.
 */
export async function askSecret(question: string): Promise<string> {
  const prefix = color(CYAN, '›') + ' ';
  const stdin = process.stdin;
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    const answer = (await getRl().question(`${prefix}${question}: `)).trim();
    return answer;
  }

  closePrompts();
  hookCursorRestore();

  return await new Promise<string>((resolve, reject) => {
    let value = '';
    let settled = false;

    const finish = (err: Error | null, result?: string) => {
      if (settled) return;
      settled = true;
      stdin.setRawMode?.(false);
      stdin.removeListener('data', onData);
      process.stdout.write('\n');
      if (err) reject(err);
      else resolve(result as string);
    };

    const onData = (chunk: Buffer | string) => {
      const s = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      for (const ch of s) {
        if (ch === '\u0003') {
          finish(new PromptCancelled());
          return;
        }
        if (ch === '\r' || ch === '\n') {
          finish(null, value.trim());
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            process.stdout.write('\b \b');
          }
          continue;
        }
        // Ignore other control characters (arrow keys, etc.).
        if (ch < ' ') continue;
        value += ch;
        process.stdout.write(color(DIM, '•'));
      }
    };

    process.stdout.write(`${prefix}${question}: `);
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

export interface SelectOption<T> {
  value: T;
  label: string;
  hint?: string;
}

export type SelectAction =
  | { type: 'up' }
  | { type: 'down' }
  | { type: 'enter' }
  | { type: 'cancel' }
  | { type: 'index'; value: number }
  | { type: 'none' };

/** Parse a raw TTY chunk into a select action. Exported for tests. */
export function parseSelectKey(input: string | Buffer): SelectAction {
  const s = typeof input === 'string' ? input : input.toString('utf8');
  if (s === '\u0003') return { type: 'cancel' };
  // Bare ESC (not an arrow prefix that arrived as a longer chunk).
  if (s === '\u001b') return { type: 'cancel' };
  if (s === '\r' || s === '\n') return { type: 'enter' };
  if (s === '\u001b[A' || s === 'k' || s === 'K') return { type: 'up' };
  if (s === '\u001b[B' || s === 'j' || s === 'J') return { type: 'down' };
  if (s.length === 1 && s >= '1' && s <= '9') {
    return { type: 'index', value: Number(s) - 1 };
  }
  return { type: 'none' };
}

export function wrapIndex(index: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return ((index + delta) % length + length) % length;
}

function renderSelect<T>(message: string, options: SelectOption<T>[], index: number): string {
  const labelWidth = Math.max(...options.map((o) => o.label.length));
  const lines: string[] = ['', `${color(BOLD, message)}`, ''];
  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const selected = i === index;
    const pointer = selected ? color(AMBER, '❯') : ' ';
    const label = selected ? color(BOLD, opt.label.padEnd(labelWidth)) : opt.label.padEnd(labelWidth);
    const hint = opt.hint ? color(DIM, `  ${opt.hint}`) : '';
    lines.push(`  ${pointer} ${label}${hint}`);
  }
  lines.push('');
  lines.push(color(DIM, '  ↑↓ move · enter select · esc cancel'));
  return lines.join('\n') + '\n';
}

function rewriteBlock(text: string, previousLines: number): number {
  const nextLines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  if (previousLines > 0) {
    process.stdout.write(`\x1b[${previousLines}A${CLEAR_DOWN}`);
  }
  process.stdout.write(text);
  return nextLines;
}

/**
 * Arrow-key list. Requires a TTY. Throws PromptCancelled on esc / Ctrl+C.
 */
export async function select<T>(
  message: string,
  options: SelectOption<T>[],
  initialIndex = 0
): Promise<T> {
  if (options.length === 0) throw new Error('select() needs at least one option');
  if (!canPrompt()) {
    throw new Error('select() requires an interactive terminal');
  }
  closePrompts();
  hookCursorRestore();

  const stdin = process.stdin;
  let index = Math.min(Math.max(0, initialIndex), options.length - 1);
  let lineCount = 0;

  return await new Promise<T>((resolve, reject) => {
    let settled = false;

    const finish = (err: Error | null, value?: T) => {
      if (settled) return;
      settled = true;
      stdin.setRawMode?.(false);
      stdin.removeListener('data', onData);
      process.stdout.write(SHOW_CURSOR);
      if (err) reject(err);
      else resolve(value as T);
    };

    const draw = () => {
      lineCount = rewriteBlock(renderSelect(message, options, index), lineCount);
    };

    const onData = (chunk: Buffer | string) => {
      const action = parseSelectKey(chunk);
      if (action.type === 'up') {
        index = wrapIndex(index, -1, options.length);
        draw();
      } else if (action.type === 'down') {
        index = wrapIndex(index, 1, options.length);
        draw();
      } else if (action.type === 'index') {
        if (action.value >= 0 && action.value < options.length) {
          index = action.value;
          draw();
        }
      } else if (action.type === 'enter') {
        const chosen = options[index];
        // Collapse the list to a single confirmation line.
        const summary = `  ${color(CYAN, '›')} ${message}  ${color(BOLD, chosen.label)}\n`;
        rewriteBlock(summary, lineCount);
        finish(null, chosen.value);
      } else if (action.type === 'cancel') {
        rewriteBlock(`  ${color(DIM, '■ cancelled')}\n`, lineCount);
        finish(new PromptCancelled());
      }
    };

    stdin.setRawMode?.(true);
    stdin.resume();
    process.stdout.write(HIDE_CURSOR);
    draw();
    stdin.on('data', onData);
  });
}

export async function confirm(question: string, defaultYes = true): Promise<boolean> {
  if (canPrompt()) {
    return select(
      question,
      [
        { value: true, label: 'Yes' },
        { value: false, label: 'No' },
      ],
      defaultYes ? 0 : 1
    );
  }
  const hint = defaultYes ? 'Y/n' : 'y/N';
  const answer = (await getRl().question(`${question} [${hint}]: `)).trim().toLowerCase();
  if (answer.length === 0) return defaultYes;
  return answer === 'y' || answer === 'yes';
}

export { HIDE_CURSOR, SHOW_CURSOR };
