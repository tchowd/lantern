import { createInterface, type Interface } from 'node:readline/promises';

let rl: Interface | null = null;

function getRl(): Interface {
  if (!rl) {
    rl = createInterface({ input: process.stdin, output: process.stdout });
  }
  return rl;
}

export function closePrompts(): void {
  if (rl) {
    rl.close();
    rl = null;
  }
}

export async function ask(question: string, fallback?: string): Promise<string> {
  const suffix = fallback ? ` (${fallback})` : '';
  const answer = (await getRl().question(`${question}${suffix}: `)).trim();
  return answer.length > 0 ? answer : (fallback ?? '');
}

export async function confirm(question: string, defaultYes = true): Promise<boolean> {
  const hint = defaultYes ? 'Y/n' : 'y/N';
  const answer = (await getRl().question(`${question} [${hint}]: `)).trim().toLowerCase();
  if (answer.length === 0) return defaultYes;
  return answer === 'y' || answer === 'yes';
}
