import { runInit } from './init';
import { runDoctor } from './doctor';
import { runMigrate } from './migrate';
import { runDashboard } from './dashboard';
import { playBanner } from './banner';
import { PromptCancelled, canPrompt, select, type SelectOption } from './prompt';
import { DIM, color } from './util';
import type { CliArgs } from './args';

export type MenuChoice =
  | 'init'
  | 'migrate'
  | 'doctor'
  | 'dashboard'
  | 'dashboard-next'
  | 'dashboard-demo'
  | 'help'
  | 'quit';

export const MENU_OPTIONS: SelectOption<MenuChoice>[] = [
  { value: 'init', label: 'Set up this project', hint: 'scaffold the route, provider, and env' },
  { value: 'migrate', label: 'Apply the database schema', hint: 'create tables in Supabase' },
  { value: 'doctor', label: 'Check the wiring', hint: 'env, route, flags, table reachability' },
  { value: 'dashboard', label: 'Open the dashboard', hint: 'localhost viewer for your data' },
  { value: 'dashboard-next', label: 'Preview the Next.js dashboard', hint: 'in-progress rewrite' },
  { value: 'dashboard-demo', label: 'Demo the dashboard', hint: 'sample data, no Supabase needed' },
  { value: 'help', label: 'Show CLI help', hint: 'commands and flags' },
  { value: 'quit', label: 'Quit' },
];

function commandArgs(command: string, extra: Record<string, string | boolean> = {}): CliArgs {
  return { positionals: [command], flags: extra };
}

export async function runInteractive(
  args: CliArgs,
  printHelp: () => void
): Promise<number> {
  if (!canPrompt()) {
    printHelp();
    return 0;
  }

  await playBanner(args.flags);
  console.log(color(DIM, '  Use the arrow keys. Commands still work: lantern init, lantern doctor, …\n'));

  let choice: MenuChoice;
  try {
    choice = await select('What do you want to do?', MENU_OPTIONS);
  } catch (err) {
    if (err instanceof PromptCancelled) return 0;
    throw err;
  }

  switch (choice) {
    case 'init':
      return runInit(args);
    case 'migrate':
      return runMigrate(commandArgs('migrate', args.flags));
    case 'doctor':
      return runDoctor(commandArgs('doctor', args.flags));
    case 'dashboard':
      return runDashboard(commandArgs('dashboard', args.flags));
    case 'dashboard-next':
      return runDashboard(commandArgs('dashboard', { ...args.flags, next: true }));
    case 'dashboard-demo':
      return runDashboard(commandArgs('dashboard', { ...args.flags, demo: true }));
    case 'help':
      printHelp();
      return 0;
    case 'quit':
      return 0;
  }
}
