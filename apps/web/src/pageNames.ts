import { MAX_PAGE_NAME, type SavedPage } from '@dp/paper';

/** A name for a new page that isn't already taken: "Wanted Poster", "Wanted Poster 2", … */
export function freshName(base: string, pages: SavedPage[]): string {
  const taken = new Set(pages.map((p) => p.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** "DAD CAUGHT RED-HANDED" -> "Dad Caught Red-handed": a list of pages shouldn't shout. */
export function nameFromHeadline(headline: string): string {
  const words = headline.replace(/\s+/g, ' ').trim();
  const soft = words === words.toUpperCase() ? words.toLowerCase().replace(/(^|\s)(\S)/g, (_, sp: string, c: string) => sp + c.toUpperCase()) : words;
  return soft.slice(0, MAX_PAGE_NAME);
}
