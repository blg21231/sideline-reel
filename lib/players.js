// Player identity, shared by the roster, My Reels and the player
// views. Entity model: GAME → TEAM (a side within the game) → PLAYER
// → CLIPS, and a player's identity is (game, team, player_number).
//
// Structured fields win: when a row carries player_team /
// player_number, the identity key and the display form derive from
// them ("White jerseys · #3"). Legacy rows carry only the free-text
// player_label, so the key falls back to parsing the label —
// "white jersey, number 3", "white jersey #3" and "white jersey
// number 3" are the same player. Keys are namespaced by era ("s|"
// structured, "l|" legacy) so the two never collide. Across games,
// players group by the same key (team descriptor + number).

const FILLER = new Set(["number", "no", "jersey", "jerseys", "player", "in", "shirt", "wearing"]);

function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function parseLegacyLabel(label) {
  if (!label) return { team: "", teamDisplay: "", number: null };
  const clean = String(label).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const numMatch = clean.match(/(\d+)\s*$/);
  const number = numMatch ? numMatch[1] : null;
  const hadJersey = /\bjerseys?\b/.test(clean);
  const team = clean
    .replace(/(\d+)\s*$/, "")
    .split(" ")
    .filter((w) => w && !FILLER.has(w))
    .join(" ");
  return {
    team,
    teamDisplay: cap(team) + (hadJersey && team ? " jersey" : ""),
    number,
  };
}

// row: anything carrying player_team / player_number / player_label
// (a reel, a segment, a sibling player-reel entry).
export function playerIdentity(row = {}) {
  const teamRaw = row.player_team != null ? String(row.player_team).trim() : "";
  const numRaw =
    row.player_number != null && row.player_number !== "" ? String(row.player_number).trim() : "";
  if (teamRaw || numRaw) {
    const teamKey = teamRaw.toLowerCase().replace(/\s+/g, " ");
    return {
      key: `s|${teamKey}|${numRaw}`,
      team: teamRaw,
      number: numRaw || null,
      display: [cap(teamRaw), numRaw ? `#${numRaw}` : null].filter(Boolean).join(" · "),
      structured: true,
    };
  }
  const p = parseLegacyLabel(row.player_label);
  return {
    key: `l|${p.team}|${p.number ?? ""}`,
    team: p.team,
    number: p.number,
    display: [p.teamDisplay, p.number ? `#${p.number}` : null].filter(Boolean).join(" · "),
    structured: false,
  };
}

// A reel's display title. The backend derives titles from fields
// at read time (game title + kind + team + number), so the stored
// title IS the derived title; derive locally only if one is missing.
export function derivedReelTitle(reel, upload) {
  if (reel?.title) return reel.title;
  if (reel?.kind === "player") {
    const idn = playerIdentity(reel);
    if (idn.structured && upload?.title) return `${upload.title} — ${idn.display}`;
    if (idn.structured) return idn.display;
  }
  return "Untitled reel";
}

// Group items (reels or sibling entries) by player identity.
// Returns [{ identity, items, moment_count, poster_url }].
// Count rule: the API reports each variant reel's count already
// merged by identity within its game, so a group's count is the
// per-game MAX across its variant reels, summed across games —
// never a plain sum, which would double-count the variants.
export function groupByPlayer(items) {
  const map = new Map();
  for (const item of items || []) {
    const idn = playerIdentity(item);
    if (!map.has(idn.key)) {
      map.set(idn.key, { identity: idn, items: [], perGame: new Map(), poster_url: null });
    }
    const g = map.get(idn.key);
    g.items.push(item);
    const gameKey = item.upload_id ?? "∅";
    g.perGame.set(gameKey, Math.max(g.perGame.get(gameKey) ?? 0, item.moment_count ?? 0));
    if (!g.poster_url && item.poster_url) g.poster_url = item.poster_url;
  }
  return [...map.values()].map(({ perGame, ...g }) => ({
    ...g,
    moment_count: [...perGame.values()].reduce((a, n) => a + n, 0),
  }));
}

// Roster ordering: by jersey number (unnumbered last), then name;
// or by moment count when sort === "moments".
export function sortPlayers(groups, sort) {
  const arr = [...groups];
  if (sort === "moments") {
    arr.sort((a, b) => b.moment_count - a.moment_count || a.identity.display.localeCompare(b.identity.display));
  } else {
    arr.sort((a, b) => {
      const an = a.identity.number != null ? Number(a.identity.number) : Number.POSITIVE_INFINITY;
      const bn = b.identity.number != null ? Number(b.identity.number) : Number.POSITIVE_INFINITY;
      return an - bn || a.identity.display.localeCompare(b.identity.display);
    });
  }
  return arr;
}
