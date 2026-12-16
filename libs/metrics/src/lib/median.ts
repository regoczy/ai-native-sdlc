/**
 * The median of a list of numbers.
 *
 * @remarks
 * Change lead time and failed deployment recovery time show the median of
 * their durations, so that one unusually long case does not dominate the
 * value (spec.md "Central value for durations"). For an even number of values
 * the median is the mean of the two middle values.
 *
 * @param values - The values, in any order; the list is not changed.
 * @returns The median.
 * @throws RangeError if `values` is empty.
 */
export function median(values: readonly number[]): number {
  if (values.length === 0) {
    throw new RangeError('The median of an empty list is not defined.');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
