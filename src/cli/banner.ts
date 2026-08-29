import { AMBER, DIM, color } from './util';
import { HIDE_CURSOR, SHOW_CURSOR } from './prompt';

export const BANNER_WORD = 'lantern';

/** 5×5 block glyphs. Every letter is the same width so a wipe/reveal stays aligned. */
export const GLYPHS: Record<string, readonly string[]> = {
  l: ['█    ', '█    ', '█    ', '█    ', '█████'],
  a: [' ███ ', '█   █', '█████', '█   █', '█   █'],
  n: ['█   █', '██  █', '█ █ █', '█  ██', '█   █'],
  t: ['█████', '  █  ', '  █  ', '  █  ', '  █  '],
  e: ['█████', '█    ', '████ ', '█    ', '█████'],
  r: ['████ ', '█   █', '████ ', '█  █ ', '█   █'],
};

const LAMP_UNLIT = ['     ', ' /¯\\ ', ' | | ', ' |_| ', '  |  '];
const LAMP_LIT = ['  *  ', ' /¯\\ ', ' |•| ', ' |_| ', '  |  '];
const FLAME_FRAMES = ['  *  ', '  +  ', "  '  ", '  *  '] as const;

const TAGLINE = 'first-party analytics';

export function shouldAnimateBanner(flags?: Record<string, string | boolean>): boolean {
  if (flags && flags.banner === false) return false;
  if (process.env.LANTERN_NO_BANNER) return false;
  if (process.env.CI) return false;
  if (!process.stdout.isTTY) return false;
  if (process.env.TERM === 'dumb') return false;
  return true;
}

export function composeWord(word: string, revealed: number): string[] {
  const count = Math.max(0, Math.min(revealed, word.length));
  const rows = ['', '', '', '', ''];
  for (let i = 0; i < count; i++) {
    const glyph = GLYPHS[word[i]];
    if (!glyph) continue;
    for (let r = 0; r < 5; r++) {
      rows[r] += (rows[r] ? ' ' : '') + glyph[r];
    }
  }
  return rows;
}

export function composeBanner(revealed: number, lamp: readonly string[]): string[] {
  const word = composeWord(BANNER_WORD, revealed);
  const rows: string[] = [];
  for (let r = 0; r < 5; r++) {
    const lampRow = lamp[r] ?? '     ';
    const wordRow = word[r] ?? '';
    rows.push(wordRow ? `${lampRow}  ${wordRow}` : lampRow);
  }
  return rows;
}

export function paintBanner(lines: string[], lit: boolean): string {
  const paint = (row: string) => (lit ? color(AMBER, row) : color(DIM, row));
  return lines.map(paint).join('\n');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rewrite(text: string, previousLines: number): number {
  const next = text.endsWith('\n') ? text : text + '\n';
  const count = next.split('\n').length - 1;
  if (previousLines > 0) {
    process.stdout.write(`\x1b[${previousLines}A\x1b[0J`);
  }
  process.stdout.write(next);
  return count;
}

function staticBanner(): string {
  const lines = composeBanner(BANNER_WORD.length, LAMP_LIT);
  return (
    '\n' +
    paintBanner(lines, true) +
    '\n' +
    color(DIM, `       ${TAGLINE}`) +
    '\n'
  );
}

/**
 * Light-the-lantern splash: unlit lamp, spark, then the wordmark reveals
 * letter by letter. Skips motion when stdout isn't a TTY, CI is set, or
 * --no-banner / LANTERN_NO_BANNER.
 */
export async function playBanner(flags?: Record<string, string | boolean>): Promise<void> {
  if (!shouldAnimateBanner(flags)) {
    process.stdout.write(staticBanner() + '\n');
    return;
  }

  process.stdout.write(HIDE_CURSOR);
  let lineCount = 0;
  try {
    const draw = (revealed: number, lamp: readonly string[], lit: boolean, tagline = false) => {
      const body = paintBanner(composeBanner(revealed, lamp), lit);
      const extra = tagline ? `\n${color(DIM, `       ${TAGLINE}`)}` : '';
      lineCount = rewrite('\n' + body + extra + '\n', lineCount);
    };

    draw(0, LAMP_UNLIT, false);
    await sleep(120);

    const spark = ['  .  ', ...LAMP_UNLIT.slice(1)];
    draw(0, spark, true);
    await sleep(90);

    draw(0, LAMP_LIT, true);
    await sleep(80);

    for (let i = 1; i <= BANNER_WORD.length; i++) {
      draw(i, LAMP_LIT, true);
      await sleep(70);
    }

    for (const flame of FLAME_FRAMES) {
      const lamp = [flame, ...LAMP_LIT.slice(1)];
      draw(BANNER_WORD.length, lamp, true, true);
      await sleep(70);
    }

    draw(BANNER_WORD.length, LAMP_LIT, true, true);
    process.stdout.write('\n');
  } finally {
    process.stdout.write(SHOW_CURSOR);
  }
}

export { TAGLINE };
