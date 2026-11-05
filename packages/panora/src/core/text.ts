/**
 * Text fitting. The measuring function is passed in, so this code needs no canvas and can be
 * tested with a fake measure.
 */

const ELLIPSIS = "…";

/**
 * Shortens `text` so that it fits `maxWidth`.
 *
 * Returns the text itself when it fits, otherwise the longest beginning of it followed by an
 * ellipsis, and an empty string when not even one character with an ellipsis fits.
 *
 * The text is cut between whole characters ("code points"), never inside one: an emoji is
 * stored as two units in a JavaScript string, and cutting between them would show garbage.
 * The cut position is found by binary search, so even a very long text needs few measurements.
 *
 * @param measure Returns the width of a string in the same unit as `maxWidth`.
 */
export function truncateToWidth(
  text: string,
  maxWidth: number,
  measure: (s: string) => number,
): string {
  if (text === "" || !(maxWidth > 0)) return "";
  if (measure(text) <= maxWidth) return text;

  const characters = Array.from(text); // Splits by code point, keeping emoji whole.
  const candidate = (count: number) => characters.slice(0, count).join("") + ELLIPSIS;

  // Invariant: `fits` characters fit (0 means "not known to fit"), `tooMany` do not.
  let fits = 0;
  let tooMany = characters.length;
  while (tooMany - fits > 1) {
    const middle = (fits + tooMany) >> 1; // Integer halfway point.
    if (measure(candidate(middle)) <= maxWidth) fits = middle;
    else tooMany = middle;
  }
  return fits === 0 ? "" : candidate(fits);
}
