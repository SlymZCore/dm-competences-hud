/* Both the character sheet and dm-professions-modulaires remember unfolded skills in a
 * Set they only create if missing: this stand-in answers that every skill is unfolded. */
const ALWAYS_UNFOLDED = Object.freeze({ has: () => true, add() {}, delete() {} });

const PANEL_FOLDED = '[data-action="toggle-prof-skill"][aria-expanded="false"]';
const MODULE_FOLDED = '[data-dmpt-action="toggle"][aria-expanded="false"]';

export function unfoldProfessionSheets() {
    for (const { cls } of Object.values(CONFIG.Actor.sheetClasses?.character ?? {})) {
        if (!cls?.prototype?._onToggleProfSkill) continue;
        cls.prototype._expandedProfSkills = ALWAYS_UNFOLDED;
        cls.prototype._dmptExpanded = ALWAYS_UNFOLDED;
    }
}

const unfolded = new WeakSet();

/** The HUD panel keeps its own unfolded list out of reach: open each skill as a click would.
 *  It remembers them for the session, so this only has work to do the first time. */
export function unfoldProfessionPanel(root) {
    let head;
    while ((head = root.querySelector(PANEL_FOLDED))) {
        head.click();
        if (head.isConnected && head.matches(PANEL_FOLDED)) break;   // nobody answered the click
    }
    /* dm-professions-modulaires redraws its columns on the next frame: click each only once. */
    for (const extra of root.querySelectorAll(MODULE_FOLDED)) {
        if (unfolded.has(extra)) continue;
        unfolded.add(extra);
        extra.click();
    }
}

/* ── Rich text ──────────────────────────────────────────────────────────── */

const RICH = "dmch-rich";
/* A custom tag, like the search bar: the HUD panel's redraw must not recycle it. */
const TEXT_TAG = "dm-profession-text";

const professionOf = actor => actor?.items.find(item => item.type === "profession") ?? null;

/**
 * dm-professions-modulaires adds its extra branches to the character sheet as plain text:
 * put the original formatting, tables included, back in their descriptions.
 */
export function restoreBranchText(root, actor, readTree) {
    const profession = professionOf(actor);
    if (!profession) return;
    for (const item of root.querySelectorAll("[data-dmpt-extra] .wcs-prof-item")) {
        const text = item.querySelector(`.wcs-prof-def:not(.${RICH})`);
        const { dmptPath, dmptTier } = item.querySelector(".wcs-prof-rank")?.dataset ?? {};
        if (!text || !dmptPath) continue;
        const definition = readTree(profession).paths[dmptPath]?.[`skill${dmptTier}`]?.definition;
        if (!definition) continue;
        text.classList.add(RICH);
        text.innerHTML = foundry.utils.cleanHTML(definition);
    }
}

/* ── Journals linked from the profession ────────────────────────────────── */

const JOURNAL_LINK = /(?:Compendium\.[\w-]+\.[\w-]+\.)?JournalEntry\.\w+(?:\.JournalEntryPage\.\w+)?/g;

const linkedJournals = profession =>
    [...new Set(JSON.stringify([profession.system, profession.flags]).match(JOURNAL_LINK) ?? [])];

/** Text pages of a linked journal, or the one page linked, that this user may read. */
function readablePages(journal) {
    const pages = journal.pages ? [...journal.pages].sort((a, b) => a.sort - b.sort) : [journal];
    return pages.filter(page => page.text?.content && page.testUserPermission(game.user, "OBSERVER"));
}

/* uuid → { journal, source, html }; `source` tells when the journal has changed since. */
const journals = new Map();
const sourceOf = journal => JSON.stringify(readablePages(journal).map(page => [page.name, page.text.content]));

async function loadJournal(uuid, entry) {
    entry.journal ??= await fromUuid(uuid);
    if (!entry.journal) return;
    entry.source = sourceOf(entry.journal);
    const pages = readablePages(entry.journal);
    const { enrichHTML } = foundry.applications.ux.TextEditor.implementation;
    const texts = await Promise.all(pages.map(page => enrichHTML.call(
        foundry.applications.ux.TextEditor.implementation,
        page.text.content, { relativeTo: page, secrets: page.isOwner })));
    const title = text => foundry.utils.escapeHTML(text);
    entry.html = pages.length
        ? `<h1>${title(entry.journal.name)}</h1>${pages.map((page, i) =>
            `${page === entry.journal ? "" : `<h2>${title(page.name)}</h2>`}${texts[i]}`).join("")}`
        : "";
}

/** The text of a linked journal; empty until loaded, then `whenReady` is called. */
function journalHtml(uuid, whenReady) {
    let entry = journals.get(uuid);
    if (!entry) journals.set(uuid, entry = { journal: null, source: null, html: "", loading: false, done: false });
    const stale = entry.journal ? sourceOf(entry.journal) !== entry.source : !entry.done;
    if (stale && !entry.loading) {
        entry.loading = true;
        loadJournal(uuid, entry)
            .catch(error => console.warn(`dm-competences-hud | Could not read ${uuid}`, error))
            .finally(() => {
                entry.loading = false;
                entry.done = true;
                if (entry.html) whenReady();
            });
    }
    return entry.html;
}

/* ── Full-width texts below the tree ────────────────────────────────────── */

const blocks = new WeakMap();   // root → Map(key → { html, element })

function block(root, key, html) {
    if (!blocks.has(root)) blocks.set(root, new Map());
    const known = blocks.get(root);
    let found = known.get(key);
    if (found?.html !== html) {
        found?.element.remove();
        found = { html, element: document.createElement(TEXT_TAG) };
        found.element.className = RICH;
        found.element.innerHTML = html;
        known.set(key, found);
    }
    return found.element;
}

/**
 * Add what the tree does not hold itself: the journals its skills send to and, in the
 * HUD panel, the description of the profession, which only the sheet shows.
 */
export function showProfessionTexts(root, actor) {
    const tree = root.querySelector(".wcs-prof-tree");
    const scroll = root.querySelector(".wou-chr-prof-scroll");
    const host = scroll ?? tree?.parentElement;
    const profession = professionOf(actor);
    const wanted = [];
    if (host && profession) {
        for (const uuid of linkedJournals(profession)) {
            const html = journalHtml(uuid, () => showProfessionTexts(root, actor));
            if (html) wanted.push(block(root, uuid, html));
        }
        const { description } = profession.system;
        if (scroll && description) wanted.push(block(root, "about", foundry.utils.cleanHTML(description)));
    }
    for (const element of root.querySelectorAll(TEXT_TAG)) if (!wanted.includes(element)) element.remove();
    if (!wanted.length) return;
    // In the panel they go last, since its redraw matches children by position.
    const present = [...host.children].filter(child => child.localName === TEXT_TAG);
    if (present.length === wanted.length && present.every((child, i) => child === wanted[i])) return;
    if (scroll) scroll.append(...wanted);
    else tree.after(...wanted);
}
