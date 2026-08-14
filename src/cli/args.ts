export interface CliArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

/**
 * Tiny argument parser. Supports:
 *   --flag            -> true
 *   --flag=value      -> "value"
 *   --flag value      -> "value" (when the next token is not a flag)
 *   --no-flag         -> false
 *   -y                -> true
 */
export function parseArgs(argv: string[]): CliArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const body = token.slice(2);
      const eq = body.indexOf('=');
      if (eq !== -1) {
        flags[body.slice(0, eq)] = body.slice(eq + 1);
      } else if (body.startsWith('no-')) {
        flags[body.slice(3)] = false;
      } else {
        const nextToken = argv[i + 1];
        if (nextToken !== undefined && !nextToken.startsWith('-')) {
          flags[body] = nextToken;
          i++;
        } else {
          flags[body] = true;
        }
      }
    } else if (token.startsWith('-') && token.length > 1) {
      for (const ch of token.slice(1)) flags[ch] = true;
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}
