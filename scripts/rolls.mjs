/** Luck and custom modifiers on rolls.
 *
 * Every roll window of the system has a "other modifier" number field. One block is added
 * to all of them; on confirmation its total goes into that field, and the system does the
 * rest. Skill rolls that had no window get a small one with such a field.
 */

const MODIFIERS_FLAG = "modifiers";
const OWN_FIELD_ID = "dmch-roll-modifier";
const LUCK_DIE = "1d10";
const LUCK_FORMULA = `${LUCK_DIE}x10`;   // every 10 is rolled again and added

/* The system's own modifier fields, and nothing from other packages. */
const FIELD = [
    `#${OWN_FIELD_ID}`,
    '.wdm-atk [name="otherMod"]',            // attack, brawl, spell
    '#wdm-def-extra-mod',                    // defence
    '.wou-skillmod-manual [name="manual"]',  // awareness, crafting
    '#wdm-skill-mod',                        // skill, from the HUD character panel
    '#wdm-carcass-mod',
    '#wdm-stealth-mod',
    '[name="dissectMod"]'
].join();
const CONFIRM = ".form-footer button[data-action], .wdm-defense-btn";
const REFUSALS = new Set(["cancel", "none"]);

/* Clicks that roll at once, on the sheets, the HUD panel and the dock popover. */
const DIRECT_ROLL = [
    '[data-action="rollSkill"]', '[data-action="rollProfSkill"]',
    ".wcs-prof-roll", ".wou-chr-prof-roll",
    ".wou-sp-skill[data-skill]", ".wou-sp-skill[data-prof-skill]"
].join();
const PANEL_SKILL = '#wou-character [data-action="roll-skill"]';

const L = (key, data) => data ? game.i18n.format(`DMCH.${key}`, data) : game.i18n.localize(`DMCH.${key}`);
const signed = value => `${value < 0 ? "−" : "+"}${Math.abs(value)}`;
const sum = parts => parts.reduce((total, part) => total + part.value, 0);

/* ── Actor data ─────────────────────────────────────────────────────────── */

const luckOf = actor => ({
    value: Number(actor.system.stats?.luck?.value) || 0,
    max: Number(actor.system.stats?.luck?.max) || 0
});
const canUseLuck = actor => actor.isOwner && (actor.type === "character" || luckOf(actor).value > 0);

/** Spend one point and roll its die, in the chat for all to see. */
async function rollLuck(actor) {
    const { value } = luckOf(actor);
    if (value < 1) {
        ui.notifications.warn(L("Roll.NoLuck", { name: actor.name }));
        return null;
    }
    await actor.update({ "system.stats.luck.value": value - 1 });
    const roll = await new Roll(LUCK_FORMULA).evaluate();
    await roll.toMessage({
        speaker: ChatMessage.getSpeaker({ actor }),
        flavor: L("Roll.LuckSpent", { name: actor.name, left: value - 1 })
    });
    return roll.total;
}

/* ── The block ──────────────────────────────────────────────────────────── */

/* Modifiers ticked last time, per character and per window title (skill, weapon…). */
const lastTicked = new Map();

function el(doc, tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function checkbox(doc, checked) {
    const input = el(doc, "input");
    input.type = "checkbox";
    input.checked = checked;
    return input;
}

function createBlock(doc, moduleId, actor, title, folded) {
    const memoryKey = `${actor.uuid}|${title}`;
    const ticked = lastTicked.get(memoryKey) ?? new Set();
    lastTicked.set(memoryKey, ticked);
    const saved = () => actor.getFlag(moduleId, MODIFIERS_FLAG) ?? [];
    const save = list => actor.setFlag(moduleId, MODIFIERS_FLAG, list);
    const chosen = () => saved().filter(({ id }) => ticked.has(id)).map(({ label, value }) => ({ label, value }));

    const block = el(doc, "section", "dmch-roll");
    const modifiers = el(doc, "details");
    modifiers.open = !folded || chosen().length > 0;
    modifiers.append(el(doc, "summary", "", L("Roll.Modifiers")));
    const list = el(doc, "div", "dmch-roll-list");
    const summary = el(doc, "output", "dmch-roll-sum");
    let luck = null;

    const updateSummary = () => {
        const total = sum(chosen());
        const terms = [total ? signed(total) : "", luck?.checked ? `+${LUCK_DIE}` : ""].filter(Boolean);
        summary.textContent = terms.length ? L("Roll.Added", { terms: terms.join(" ") }) : "";
    };

    if (canUseLuck(actor)) {
        const { value, max } = luckOf(actor);
        const row = el(doc, "label", "dmch-roll-luck");
        luck = checkbox(doc, false);
        luck.disabled = value < 1;
        luck.addEventListener("change", updateSummary);
        const icon = el(doc, "i", "fa-solid fa-clover");
        row.append(luck, icon, el(doc, "span", "dmch-roll-name", L("Roll.UseLuck", { name: actor.name })),
            el(doc, "span", "dmch-roll-value", `${value} / ${max}`));
        block.append(row);
    }

    const drawList = () => {
        list.replaceChildren(...saved().map(({ id, label, value }) => {
            const row = el(doc, "div", "dmch-roll-item");
            const tick = el(doc, "label");
            const box = checkbox(doc, ticked.has(id));
            box.addEventListener("change", () => {
                if (box.checked) ticked.add(id);
                else ticked.delete(id);
                updateSummary();
            });
            tick.append(box, el(doc, "span", "dmch-roll-name", label), el(doc, "span", "dmch-roll-value", signed(value)));
            row.append(tick);
            if (actor.isOwner) {
                const remove = el(doc, "button", "dmch-roll-remove");
                remove.type = "button";
                remove.title = L("Roll.Remove", { label });
                remove.setAttribute("aria-label", remove.title);
                remove.append(el(doc, "i", "fa-solid fa-trash"));
                remove.addEventListener("click", async () => {
                    await save(saved().filter(modifier => modifier.id !== id));
                    ticked.delete(id);
                    drawList();
                });
                row.append(remove);
            }
            return row;
        }));
        updateSummary();
    };
    modifiers.append(list);
    block.append(modifiers);

    if (actor.isOwner) {
        const row = el(doc, "div", "dmch-roll-add");
        const name = el(doc, "input");
        name.type = "text";
        name.placeholder = L("Roll.NewName");
        name.setAttribute("aria-label", name.placeholder);
        const amount = el(doc, "input");
        amount.type = "number";
        amount.step = "1";
        amount.placeholder = "+2";
        amount.setAttribute("aria-label", L("Roll.NewValue"));
        const add = el(doc, "button", "", L("Roll.Add"));
        add.type = "button";
        const submit = async () => {
            const value = Math.round(Number(amount.value) || 0);
            if (!value) return amount.focus();
            const id = foundry.utils.randomID();
            await save([...saved(), { id, label: name.value.trim() || L("Roll.Unnamed"), value }]);
            ticked.add(id);
            name.value = amount.value = "";
            drawList();
            name.focus();
        };
        add.addEventListener("click", submit);
        for (const input of [name, amount]) {
            input.addEventListener("keydown", event => {
                if (event.key !== "Enter") return;
                event.preventDefault();   // would confirm the roll
                submit();
            });
        }
        row.append(name, amount, add);
        modifiers.append(row);
    }
    block.append(summary);
    drawList();

    /* The windows recompute themselves on every change of their own fields. */
    for (const type of ["input", "change"]) block.addEventListener(type, event => event.stopPropagation());

    return {
        element: block,
        isUsed: () => !!luck?.checked || chosen().length > 0,
        /** @returns {Promise<{label: string, value: number}[]|null>} null when the luck point was refused. */
        async settle() {
            const parts = chosen();
            if (!luck?.checked) return parts;
            const value = await rollLuck(actor);
            return value === null ? null : [...parts, { label: L("Roll.LuckLabel"), value }];
        }
    };
}

/* ── Windows ────────────────────────────────────────────────────────────── */

/* Named breakdown of the modifier about to be rolled, for the chat card. */
let breakdown = null;

function takeBreakdown(actor, situational) {
    const found = breakdown;
    if (!found || found.actor !== actor || sum(found.parts) !== (Number(situational) || 0)) return null;
    breakdown = null;
    return Date.now() < found.expires ? found.parts : null;
}

/** Lift a window whose buttons ended up behind the bottom bar. */
function keepAboveDock(dialog) {
    const dock = document.getElementById("wou-dock");
    if (!dock || !dialog.element?.isConnected || dialog.element.ownerDocument !== document) return;
    const { bottom, height } = dialog.element.getBoundingClientRect();
    const limit = dock.getBoundingClientRect().top - 8;
    if (bottom > limit) dialog.setPosition({ top: Math.max(8, limit - height) });
}

function addBlock(dialog, moduleId, actorFor) {
    const { element } = dialog;
    const field = () => element.querySelector(FIELD);
    // Brawl swaps its fields with the chosen action, and some actions have no modifier.
    if (!field() && !element.matches(".wdm-atk-dialog")) return;
    if (element.querySelector(".dmch-roll")) return;
    const actor = actorFor(element);
    if (!actor) return;

    // The combat windows are long already.
    const folded = !element.querySelector(`#${OWN_FIELD_ID}, #wdm-skill-mod`);
    const block = createBlock(element.ownerDocument, moduleId, actor, dialog.title, folded);
    element.classList.add("dmch-roll-window");
    // Once Foundry has placed the window, and whenever the block grows.
    new ResizeObserver(() => keepAboveDock(dialog)).observe(block.element);
    const defence = element.querySelector(".wdm-defense-prompt-mods");
    if (defence) defence.after(block.element);
    else element.querySelector(".form-footer").before(block.element);
    const showIfUsable = () => { block.element.hidden = !field(); };
    showIfUsable();
    element.addEventListener("change", () => setTimeout(showIfUsable));   // after the swap

    let state = "open";
    element.addEventListener("click", async event => {
        const button = event.target.closest(CONFIRM);
        if (!button || button.disabled || REFUSALS.has(button.dataset.action) || state === "settled") return;
        const input = field();
        if (state === "open" && (!input || !block.isUsed())) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (state === "settling") return;
        state = "settling";
        let parts = null;
        try {
            parts = await block.settle();
        } catch (error) {
            console.error(`${moduleId} | Luck could not be spent`, error);
            ui.notifications.error(L("Roll.LuckError"));
        }
        if (!parts) {
            state = "open";
            return;
        }
        const manual = Math.round(Number(input.value) || 0);
        if (manual) parts.unshift({ label: game.i18n.localize("WITCHER.Common.Mod"), value: manual });
        input.value = String(sum(parts));
        breakdown = { actor, parts, expires: Date.now() + 5000 };
        state = "settled";
        // Not within this click: after the Enter key, browsers ignore one nested in the other.
        setTimeout(() => button.click());
    }, { capture: true });
}

/* Whose window is being opened by askModifier(). */
let asking = null;

/** Open the roll window for `actor`; null when it is dismissed. */
export async function askModifier(actor, title, initial) {
    asking = actor;
    const content = el(document, "div");   // Foundry wants this one bare
    const row = el(document, "div", "dmch-roll-manual");
    const label = el(document, "label", "", L("Roll.Modifier"));
    label.htmlFor = OWN_FIELD_ID;
    const input = el(document, "input");
    input.id = OWN_FIELD_ID;
    input.type = "number";
    input.step = "1";
    input.setAttribute("value", String(Number(initial) || 0));
    input.autofocus = true;
    row.append(label, input);
    content.append(row);
    const result = await foundry.applications.api.DialogV2.wait({
        window: { title, icon: "fa-solid fa-dice-d10" },
        classes: ["dmch-roll-dialog"],
        position: { width: 400 },
        content,
        buttons: [
            {
                action: "roll", label: game.i18n.localize("WITCHER.Common.Roll"), icon: "fa-solid fa-dice-d10", default: true,
                callback: (_event, _button, dialog) => ({
                    value: Math.round(Number(dialog.element.querySelector(`#${OWN_FIELD_ID}`).value) || 0)
                })
            },
            { action: "cancel", label: game.i18n.localize("WITCHER.Common.Cancel"), icon: "fa-solid fa-xmark" }
        ],
        rejectClose: false,
        render: (_event, dialog) => dialog.element.querySelector(`#${OWN_FIELD_ID}`).select()
    });
    return result && typeof result === "object" ? result.value : null;
}

/* ── Wiring ─────────────────────────────────────────────────────────────── */

/* Set for the duration of one click on a skill: the system starts the roll within it. */
let clicked = false;

function takeClick() {
    const was = clicked;
    clicked = false;
    return was;
}

/** Profession rolls take no breakdown: name the parts on the chat card itself. */
async function withNamedParts(actor, parts, roll) {
    const chip = (label, value) => '<span class="wdm-chip"><span class="wdm-chip-k">'
        + `${foundry.utils.escapeHTML(label)}</span><span class="wdm-chip-v">${value}</span></span>`;
    const total = sum(parts);
    const lump = chip(game.i18n.localize("WITCHER.Common.Mod"), `${total >= 0 ? "+" : ""}${total}`);
    const id = Hooks.on("preCreateChatMessage", message => {
        if (message.speaker.actor !== actor.id || !message.content.includes(lump)) return;
        const named = parts.map(({ label, value }) => chip(label, signed(value))).join("");
        message.updateSource({ content: message.content.replace(lump, () => named) });
    });
    try {
        return await roll();
    } finally {
        Hooks.off("preCreateChatMessage", id);
    }
}

/**
 * @param {string} moduleId
 * @param {() => boolean} asksFirst   Whether a click on a skill opens the window.
 */
export async function setupRolls(moduleId, asksFirst) {
    const { getAssignedActor, getPanelActor } = await import(
        new URL("../../../systems/witcher-ttrpg-death-march/module/chrome/lib/actor.js", import.meta.url));
    const proto = CONFIG.Actor.documentClass.prototype;

    /* Actors in the middle of an attack or a spell: their window does not say whose it is. */
    const acting = [];
    for (const method of ["weaponAttack", "brawlAttack", "castSpell"]) {
        const original = proto[method];
        proto[method] = async function (...args) {
            acting.push(this);
            try {
                return await original.apply(this, args);
            } finally {
                acting.splice(acting.lastIndexOf(this), 1);
            }
        };
    }

    const actorFor = element => {
        if (element.querySelector(`#${OWN_FIELD_ID}`)) return asking;
        if (element.matches(".wdm-atk-dialog")) return acting.at(-1) ?? getAssignedActor();
        if (element.querySelector("#wdm-skill-mod")) return getPanelActor("character");
        // An incoming attack does not name its target; a GM may be answering for anyone.
        if (element.matches(".wdm-defense-prompt-dialog") && game.user.isGM) return null;
        return getAssignedActor();
    };
    Hooks.on("renderDialogV2", dialog => addBlock(dialog, moduleId, actorFor));

    window.addEventListener("click", event => {
        const target = event.target.closest?.(`${DIRECT_ROLL}, ${PANEL_SKILL}`);
        if (!target) return;
        const direct = event.shiftKey || !asksFirst();
        if (target.matches(PANEL_SKILL)) {
            if (!direct) return;   // the system already opens a window there
            event.preventDefault();
            event.stopImmediatePropagation();
            getPanelActor("character")?.rollSkill(target.dataset.skill);
        } else if (!direct) {
            clicked = true;
            setTimeout(() => { clicked = false; });
        }
    }, { capture: true });

    const { rollSkill, rollSkillCheck, rollProfessionSkill } = proto;
    proto.rollSkill = async function (key, options = {}) {
        if (!takeClick()) return rollSkill.call(this, key, options);
        const label = game.i18n.localize(CONFIG.WITCHER.skillLabel(key));
        const situational = await askModifier(this, label, options.situational);
        return situational === null ? null : rollSkill.call(this, key, { ...options, situational });
    };
    proto.rollSkillCheck = async function (entry, dc = null, options = {}) {
        const situationalParts = takeBreakdown(this, options.situational);
        return rollSkillCheck.call(this, entry, dc, situationalParts ? { ...options, situationalParts } : options);
    };
    proto.rollProfessionSkill = async function (slot, options = {}) {
        let { situational } = options;
        if (takeClick() && statOf(slot)) {
            situational = await askModifier(this, slot.skillName, situational);
            if (situational === null) return null;
        }
        const parts = takeBreakdown(this, situational);
        const roll = () => rollProfessionSkill.call(this, slot, { ...options, situational });
        return parts ? withNamedParts(this, parts, roll) : roll();
    };
}

const statOf = slot => slot?.skillName && slot.stat && slot.stat !== "none";
