/**
 * Web addresses from map data. Map data is untrusted, so an address is checked before it is
 * put on a link.
 */

/**
 * Returns a URL that is safe to put on a link, or null. Only web addresses are accepted:
 * map data is untrusted, and a "javascript:" address would run code when clicked.
 */
export function safeHref(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const text = url.trim();
  // Browsers ignore tabs and line breaks inside an address, so "java\nscript:" would run code.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is rejected here
  if (text === "" || /[\u0000-\u001f\u007f]/.test(text)) return null;
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(text);
  // An address with a scheme must be a web address. One without a scheme is relative to the page.
  if (scheme) return /^https?$/i.test(scheme[1]!) ? text : null;
  return text;
}
