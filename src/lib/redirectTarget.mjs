// A link to a URL we 301 (data/routes/redirects.json) is written as its destination, so a merged page
// never leaves a redirect, or on a static preview a 404, behind in our own navigation.
import table from "../../data/routes/redirects.json" with { type: "json" };

const bare = (path) => path.replace(/\/+$/, "") || "/";
const moved = new Map(table.redirects.map((entry) => [bare(entry.source), entry.destination]));

/** The destination of a redirected path, or the path itself. */
export const redirectTarget = (path) => moved.get(bare(path)) ?? path;

/** A registry entry whose URL was merged away must not be listed again under its destination. */
export const stillOwnPage = (entry) => !moved.has(bare(entry.path));

// The engine's related list may name a page since merged away. Its list item is dropped (the merged
// destination is often this very page); a link in running text is pointed at the destination.
export const followMoves = (article) => article
  .replace(/<li><a href="(\/[^"#?]*)"[^>]*>[^<]*<\/a><\/li>/g, (item, href) => (redirectTarget(href) === href ? item : ""))
  .replace(/href="(\/[^"#?]*)"/g, (_, href) => `href="${redirectTarget(href)}"`);
