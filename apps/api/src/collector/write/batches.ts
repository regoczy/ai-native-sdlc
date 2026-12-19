/**
 * The most rows one `INSERT` writes.
 *
 * @remarks
 * PostgreSQL accepts at most 65,535 parameters in a statement, and every value
 * of a row is one.
 */
const BATCH_SIZE = 1000;

/** Splits rows into parts that one `INSERT` can write; none if there are no rows. */
export function batches<T>(rows: readonly T[]): T[][] {
  const parts: T[][] = [];
  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    parts.push(rows.slice(start, start + BATCH_SIZE));
  }
  return parts;
}
