/** Stat order follows the system's own sheets. */
export const STAT_COLORS = Object.freeze({
    int: "#e6cc4a",
    ref: "#62bdf5",
    dex: "#b788f5",
    body: "#ea6b66",
    spd: "#4cc9c4",
    emp: "#ee92c4",
    cra: "#4a6ee0",
    will: "#62c983",
    luck: "#c9d2d8"
});

export const STATS = Object.freeze(Object.keys(STAT_COLORS));

/* The system prints either the raw key ("BODY") or an abbreviation ("BOD"). */
const STAT_TAGS = { bod: "body", wil: "will", luc: "luck" };

export function normalize(text) {
    return String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/** Resolve a stat tag printed by the system to its key, or null. */
export function statFromTag(tag) {
    const key = normalize(tag);
    const stat = STAT_TAGS[key] ?? key;
    return STATS.includes(stat) ? stat : null;
}

/**
 * Build the row test for one search.
 * A query that is exactly a stat name ("int", "volonté") keeps that stat only;
 * otherwise a row matches on its own name or on the beginning of its stat name.
 * @param {string} query
 * @param {string|null} onlyStat              Stat picked with the coloured buttons.
 * @param {Record<string, string[]>} names    Searchable names per stat.
 * @returns {(stat: string|null, skill: string) => boolean}
 */
export function createMatcher(query, onlyStat, names) {
    const q = normalize(query);
    const having = test => new Set(Object.keys(names).filter(stat => names[stat].some(n => test(normalize(n)))));
    const exact = q ? having(name => name === q) : new Set();
    const partial = q ? having(name => name.startsWith(q)) : new Set();
    return (stat, skill) => {
        if (onlyStat && stat !== onlyStat) return false;
        if (!q) return true;
        if (exact.size) return exact.has(stat);
        return partial.has(stat) || normalize(skill).includes(q);
    };
}
