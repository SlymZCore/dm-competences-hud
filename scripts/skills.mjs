import { STATS, createMatcher, statFromTag } from "./stats.mjs";

/* Where each view keeps its skills, and where its search bar goes. */
const VIEWS = [
    {   // Character sheet
        group: ".wcs-skill-group", row: ".wcs-skill-line", name: ".wcs-skill-name",
        mount: (root, bar) => root.querySelector(".wcs-skill-groups").before(bar)
    },
    {   // Monster sheet
        group: ".wdm-skill-group", row: ".wdm-skill-row", name: ".wdm-skill-name",
        mount: (root, bar) => root.querySelector(".wdm-skills-groups").before(bar)
    },
    {   // HUD character panel. Its redraw matches children by index, so the bar must stay last.
        group: ".wou-chr-skill-section", row: ".wou-chr-skill", name: ".wou-chr-skill-name",
        mount: (root, bar) => root.querySelector(".wou-chr-ip-banner")?.append(bar)
    }
];

/* Profession skills print their stat in a small tag instead of being grouped. */
const PROFESSION_ROWS = [
    [".wcs-prof-item", ".wcs-prof-stat"],
    [".wou-chr-prof-box", ".wou-chr-prof-stat"],
    [".wou-sp-skill[data-prof-skill]", ".stat-tag"]
];

/* A custom tag, so the HUD panel's redraw never recycles it into another element. */
const BAR_TAG = "dm-skill-search";
const HIDE = "data-dmch-hide";
const STAT = "data-dmch-stat";
const ZERO = "data-dmch-zero";

const states = new WeakMap();

const L = (key, data) => data ? game.i18n.format(`DMCH.${key}`, data) : game.i18n.localize(`DMCH.${key}`);
const abbreviation = stat => game.i18n.localize(`WITCHER.Chrome.Character.StatAbbr.${stat}`);

function statNames() {
    return Object.fromEntries(STATS.map(stat => [stat, [
        stat,
        abbreviation(stat),
        game.i18n.localize(`WITCHER.St${stat.charAt(0).toUpperCase()}${stat.slice(1)}`),
        L(`Stat.${stat}`)
    ]]));
}

/* Only write on change: these attributes are themselves observed. */
function setAttribute(element, name, value) {
    if (value === null) {
        if (element.hasAttribute(name)) element.removeAttribute(name);
    } else if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function tagStats(root) {
    for (const element of root.querySelectorAll(".wou-sp-tab[data-stat], .wou-sp-panel[data-stat]")) {
        setAttribute(element, STAT, statFromTag(element.dataset.stat));
    }
    for (const [row, tag] of PROFESSION_ROWS) {
        for (const element of root.querySelectorAll(row)) {
            setAttribute(element, STAT, statFromTag(element.querySelector(tag)?.textContent));
        }
    }
}

function createBar(root, state) {
    const doc = root.ownerDocument;
    const bar = doc.createElement(BAR_TAG);
    const field = doc.createElement("span");
    field.className = "dmch-field";
    const icon = doc.createElement("i");
    icon.className = "fa-solid fa-magnifying-glass";
    const input = doc.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = L("Search.Placeholder");
    input.setAttribute("aria-label", L("Search.Label"));
    const clear = doc.createElement("button");
    clear.type = "button";
    clear.className = "dmch-clear";
    clear.title = L("Search.Clear");
    clear.setAttribute("aria-label", clear.title);
    clear.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    field.append(icon, input, clear);
    const chips = doc.createElement("span");
    chips.className = "dmch-chips";
    const empty = doc.createElement("span");
    empty.className = "dmch-empty";
    empty.setAttribute("role", "status");
    bar.append(field, chips, empty);

    const reset = () => {
        state.query = input.value = "";
        state.stat = null;
        refresh(root);
    };
    input.addEventListener("input", () => {
        state.query = input.value;
        refresh(root);
    });
    input.addEventListener("keydown", event => {
        if (event.key === "Enter") event.preventDefault();
        if (event.key === "Escape" && (state.query || state.stat)) {
            event.preventDefault();
            event.stopPropagation();
            reset();
        }
    });
    /* A redraw takes the bar out of the page and drops its focus; a short delay
     * tells that apart from the user leaving the field. */
    input.addEventListener("focus", () => {
        clearTimeout(state.blurTimer);
        state.focused = true;
    });
    input.addEventListener("blur", () => {
        state.blurTimer = setTimeout(() => { state.focused = false; }, 50);
    });
    clear.addEventListener("click", () => {
        reset();
        input.focus();
    });
    chips.addEventListener("click", event => {
        const chip = event.target.closest("button");
        if (!chip) return;
        const stat = chip.getAttribute(STAT);
        state.stat = state.stat === stat ? null : stat;
        refresh(root);
    });
    /* The sheets save on every change event: a search is not a change to the actor. */
    for (const type of ["input", "change"]) bar.addEventListener(type, event => event.stopPropagation());
    return Object.assign(state, { bar, input, clear, chips, empty });
}

function updateChips(state, stats) {
    const signature = stats.join();
    if (state.chipStats !== signature) {
        state.chipStats = signature;
        state.chips.replaceChildren(...stats.map(stat => {
            const chip = state.chips.ownerDocument.createElement("button");
            chip.type = "button";
            chip.setAttribute(STAT, stat);
            chip.textContent = abbreviation(stat);
            chip.title = L("Search.Only", { stat: L(`Stat.${stat}`) });
            return chip;
        }));
    }
    for (const chip of state.chips.children) {
        setAttribute(chip, "aria-pressed", String(chip.getAttribute(STAT) === state.stat));
    }
}

function mountBar(root, view, state) {
    if (!root.contains(state.bar)) {
        const { selectionStart, selectionEnd } = state.input;
        const refocus = state.focused;
        view.mount(root, state.bar);
        const doc = root.ownerDocument;
        if (refocus && state.bar.isConnected && (!doc.activeElement || doc.activeElement === doc.body)) {
            state.input.focus({ preventScroll: true });
            state.input.setSelectionRange(selectionStart, selectionEnd);
        }
    }
    /* Read-only sheets disable every control they contain. */
    for (const control of state.bar.querySelectorAll("input, button")) {
        if (control.disabled) control.disabled = false;
    }
}

/** Bring one view up to date: stat tags, search bar, visible rows. Safe to repeat. */
export function refresh(root) {
    tagStats(root);
    const view = VIEWS.find(v => root.querySelector(v.group));
    if (!view) return;
    const state = states.get(root) ?? { query: "", stat: null, focused: false };
    states.set(root, state);
    if (!state.bar) createBar(root, state);

    const groups = Array.from(root.querySelectorAll(view.group), element => ({
        element,
        stat: statFromTag(element.querySelector("[data-stat]")?.dataset.stat)
    }));
    const present = new Set(groups.map(group => group.stat));
    if (!present.has(state.stat)) state.stat = null;
    updateChips(state, STATS.filter(stat => present.has(stat)));
    mountBar(root, view, state);

    const matches = createMatcher(state.query, state.stat, statNames());
    let found = false;
    for (const { element, stat } of groups) {
        setAttribute(element, STAT, stat);
        let visible = false;
        for (const row of element.querySelectorAll(view.row)) {
            const shown = matches(stat, row.querySelector(view.name)?.textContent);
            setAttribute(row, HIDE, shown ? null : "");
            const modifier = row.querySelector(".wcs-skill-mod");
            if (modifier) setAttribute(modifier, ZERO, Number(modifier.textContent) ? null : "");
            visible ||= shown;
        }
        setAttribute(element, HIDE, visible ? null : "");
        found ||= visible;
    }
    state.clear.hidden = !state.query && !state.stat;
    const message = found ? "" : L("Search.Empty");
    if (state.empty.textContent !== message) state.empty.textContent = message;
}

const watched = new WeakSet();

/** Keep a view up to date through every redraw; `extra` runs along with each update. */
export function watch(root, extra) {
    const update = () => {
        extra?.(root);
        refresh(root);
    };
    if (!watched.has(root)) {
        watched.add(root);
        new MutationObserver(update).observe(root, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: [HIDE, STAT]
        });
    }
    update();
}
