// A minimal in-memory stand-in for the chainable Supabase/PostgREST query
// builder — the same pattern already verified against the real aggregation
// logic in lantern's test/queries.test.js, promoted here to a runtime module
// so --demo mode can feed queries.ts realistic data with no real Supabase
// project needed.

type Row = Record<string, unknown>;

interface QueryResult {
  data: Row[] | null;
  error: null;
}

class FakeQueryBuilder implements PromiseLike<QueryResult> {
  private rows: Row[];
  private cols: string[] | null = null;
  private sortSpecs: { col: string; ascending: boolean }[] = [];
  private limitN: number | null = null;

  constructor(rows: Row[]) {
    this.rows = rows.slice();
  }

  select(colsArg: string): this {
    this.cols = colsArg === '*' ? null : colsArg.split(',').map((s) => s.trim());
    return this;
  }

  eq(col: string, val: unknown): this {
    this.rows = this.rows.filter((r) => r[col] === val);
    return this;
  }

  gte(col: string, val: unknown): this {
    this.rows = this.rows.filter((r) => (r[col] as string) >= (val as string));
    return this;
  }

  in(col: string, values: unknown[]): this {
    const set = new Set(values);
    this.rows = this.rows.filter((r) => set.has(r[col]));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }): this {
    this.sortSpecs.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number): this {
    this.limitN = n;
    return this;
  }

  then<TResult1 = QueryResult, TResult2 = never>(
    onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): PromiseLike<TResult1 | TResult2> {
    let result = this.rows.slice();
    if (this.sortSpecs.length) {
      const specs = this.sortSpecs;
      result.sort((a, b) => {
        for (const { col, ascending } of specs) {
          const av = a[col] as string | number;
          const bv = b[col] as string | number;
          if (av < bv) return ascending ? -1 : 1;
          if (av > bv) return ascending ? 1 : -1;
        }
        return 0;
      });
    }
    if (this.limitN != null) result = result.slice(0, this.limitN);
    if (this.cols) {
      const cols = this.cols;
      result = result.map((r) => {
        const o: Row = {};
        for (const c of cols) o[c] = r[c] === undefined ? null : r[c];
        return o;
      });
    }
    return Promise.resolve({ data: result, error: null }).then(onfulfilled, onrejected);
  }
}

export interface FakeClient {
  from(table: string): FakeQueryBuilder;
}

export function createFakeClient(tables: Record<string, Row[]>): FakeClient {
  return {
    from(table: string) {
      return new FakeQueryBuilder(tables[table] ?? []);
    },
  };
}
