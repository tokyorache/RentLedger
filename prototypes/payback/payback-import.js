// Parse a seller's game list and match it against the RentalGames catalog.

const ALIASES = new Map([
  ['gta 5', 'grand theft auto v'],
  ['gta v', 'grand theft auto v'],
  ['gtav', 'grand theft auto v'],
  ['гта 5', 'grand theft auto v'],
  ['gta 4', 'grand theft auto iv'],
  ['gta iv', 'grand theft auto iv'],
  ['red dead redemption 2', 'red dead redemption 2'],
  ['rdr 2', 'red dead redemption 2'],
  ['rdr2', 'red dead redemption 2'],
  ['pubg', 'pubg battlegrounds'],
  ['the witcher 3', 'the witcher 3 wild hunt'],
  ['ведьмак 3', 'the witcher 3 wild hunt'],
  ['cs2', 'counter strike 2'],
  ['кс 2', 'counter strike 2'],
]);

export function normalizeGameTitle(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/[’`´]/g, "'")
    .replace(/[™®©]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function splitGameList(text) {
  return String(text || '')
    .split(/[\r\n,;]+/)
    .map(raw => raw
      .trim()
      .replace(/^[\s"'«»]+|[\s"'«»]+$/g, '')
      .replace(/^\s*(?:\d+[.)]|[-–—•·*])\s*/, '')
      .replace(/\s*[(\[]\s*(?:steam|pc)\s*[)\]]\s*$/i, '')
      .replace(/\s*[-–—|]\s*(?:steam|pc|epic(?:\s+games)?)\s*$/i, '')
      .replace(/\s+(?:steam|pc)\s*$/i, '')
      .trim())
    .filter(Boolean);
}

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

function similarity(a, b) {
  const longest = Math.max(a.length, b.length);
  if (!longest) return 0;
  return 1 - editDistance(a, b) / longest;
}

/**
 * Match pasted titles to catalog games. Only confident matches are returned as
 * matches; too-different titles stay unmatched, and close runners-up are marked
 * ambiguous so they are not silently added.
 */
export function matchGameList(text, catalog) {
  const rows = (catalog || []).map(game => ({
    game,
    norm: normalizeGameTitle(game.name),
    platform: game.platform || '',
  }));
  const exact = new Map();
  for (const row of rows) {
    if (!exact.has(row.norm)) exact.set(row.norm, []);
    exact.get(row.norm).push(row);
  }

  const matches = [], unmatched = [], ambiguous = [], seen = new Set(), seenIds = new Set();
  let duplicates = 0;

  for (const raw of splitGameList(text)) {
    const input = normalizeGameTitle(raw);
    if (!input) continue;
    if (seen.has(input)) { duplicates++; continue; }
    seen.add(input);
    const alias = ALIASES.get(input);
    const query = alias || input;
    let candidates = exact.get(query) || [];
    if (!candidates.length) {
      const ranked = rows.map(row => ({ row, score: similarity(query, row.norm) }))
        .sort((a, b) => b.score - a.score || (a.row.platform === 'steam' ? -1 : 0) - (b.row.platform === 'steam' ? -1 : 0));
      const top = ranked[0], second = ranked[1];
      if (!top || top.score < .88) {
        if (top && top.score >= .72) {
          unmatched.push({ input: raw, suggestions: [top.row.game.name, ...(second && second.score >= .72 ? [second.row.game.name] : [])] });
        } else {
          unmatched.push({ input: raw, suggestions: [] });
        }
        continue;
      }
      if (second && top.score - second.score < .035) {
        ambiguous.push({ input: raw, candidates: [top.row.game.name, second.row.game.name] });
        continue;
      }
      candidates = [top.row];
    }
    if (candidates.length > 1) {
      ambiguous.push({ input: raw, candidates: candidates.slice(0, 3).map(row => row.game.name) });
      continue;
    }
    const game = candidates[0].game;
    if (seenIds.has(game.id)) { duplicates++; continue; }
    seenIds.add(game.id);
    matches.push({ input: raw, game });
  }

  return {
    matches,
    unmatched,
    ambiguous,
    duplicates,
    // Exact duplicate catalog rows are rare; keep the Steam row when possible.
    fullMatch: unmatched.length === 0 && ambiguous.length === 0,
  };
}
