/** Monster abilities: used from the sheet or the action menu, or applied by themselves.
 *
 * The rules sit on each monster, in this module's "abilities" flag, one entry per effect:
 *   ability    name of the ability on the sheet; `label` tells apart several uses of one
 *   attack     { base } or { skills, mod }: the monster rolls, and its total is the DC
 *   save       { skills, dc }: what the target rolls; `shield` also allows a block
 *   damage, type, where ("torso" | "random" | "all"), perPoint (dice per point missed)
 *   statuses   [[id, chance in %]]; stun: Stun save modifier; push: metres
 *   self       "invisible"
 *   regen, drain, aura, thorns, morale: automatic; `off` disables one
 */

const SYSTEM_ID = "witcher-ttrpg-death-march";
const ABILITIES = "abilities";
const CARD = "ability";
const ALL_LOCATIONS = ["head", "torso", "rightArm", "leftArm", "rightLeg", "leftLeg"];
const WEAPON_SKILLS = ["brawling", "melee", "swordsmanship", "smallblades", "staffspear"];
const DEFENCE_SKILLS = ["dodge", "athletics"];
const BITE = /bite|morsure/i;
const LOSS_WAIT_MS = 2000;
const LOSS_AGE_MS = 10000;   // 3D dice may roll between the wound and its announcement

const L = (key, data) => data ? game.i18n.format(`DMCH.Monster.${key}`, data) : game.i18n.localize(`DMCH.Monster.${key}`);
const esc = text => foundry.utils.escapeHTML(String(text ?? ""));
const hpOf = actor => actor.system.derivedStats?.hp ?? { value: 0, max: 0 };
const skillLabel = key => game.i18n.localize(CONFIG.WITCHER.skillLabel(key));
const statusLabel = id => game.i18n.localize(CONFIG.statusEffects.find(status => status.id === id)?.name ?? id);

const isAutomatic = spec => ["regen", "drain", "aura", "thorns", "morale"].some(kind => kind in spec);

async function roll(formula) {
    return (await new Roll(formula).evaluate()).total;
}

function say(actor, content, { secret = false } = {}) {
    return ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `<p>${content}</p>`,
        ...(secret ? { whisper: game.users.filter(user => user.isGM).map(user => user.id) } : {})
    });
}

/**
 * @param {object} options
 * @param {string} options.moduleId
 * @param {() => boolean} options.isEnabled          Whether abilities apply by themselves.
 * @param {(actor: Actor, title: string) => Promise<number|null>} options.askModifier
 */
export async function setupMonsters({ moduleId, isEnabled, askModifier }) {
    const system = path => import(new URL(`../../../systems/${SYSTEM_ID}/module/${path}`, import.meta.url));
    const [{ emitApplyDamage, emitApplyStatus }, distances, { pushToken }, config, { rollWitcherD10 }] = await Promise.all([
        system("setup/socketHook.mjs"), system("mechanics/gridDistance.mjs"), system("mechanics/pushToken.mjs"),
        system("setup/config.mjs"), system("rolls/extendedRoll.mjs")
    ]);
    const report = error => {
        console.error(`${moduleId} | Monster ability failed`, error);
        ui.notifications.error(L("Error"));
    };
    const specsOf = actor => actor?.getFlag?.(moduleId, ABILITIES) ?? [];
    const automatic = (actor, kind) => specsOf(actor).filter(spec => kind in spec && !spec.off);

    /* ── Effects on a target (active GM only) ───────────────────────────── */

    async function inflict(spec, { source, target, token, sourceToken, missedBy, message }) {
        const wasStaggered = target.statuses.has("staggered");
        let locations = [];
        if (spec.damage) {
            if (spec.where === "all") locations = ALL_LOCATIONS;
            else if (spec.where === "random") {
                const table = target.type === "monster" ? target.system.combat?.hitLocationTable ?? "monster" : "human";
                locations = [(await config.rollHitLocation(table)).loc];
            } else locations = ["torso"];
            const formula = spec.perPoint ? `${Math.max(1, missedBy)}d6` : spec.damage;
            for (const locationKey of locations) {
                await emitApplyDamage({
                    targetUuid: target.uuid,
                    sourceUuid: source.uuid,
                    weaponDamage: await roll(formula),
                    damageTypes: [spec.type],
                    locationKey,
                    locationLabel: game.i18n.localize(config.locationLabelKey(locationKey, target.type === "monster" ? "monster" : "human")),
                    attackMessageUuid: message.uuid
                });
            }
        }
        for (const [statusId, chance] of spec.statuses ?? []) {
            if (chance < 100) {
                const total = await roll("1d100");
                const applies = total <= chance;
                await say(target, L(applies ? "ChanceHit" : "ChanceMiss",
                    { name: esc(target.name), status: statusLabel(statusId), total, chance }));
                if (!applies) continue;
            }
            await emitApplyStatus({ targetUuid: target.uuid, statusId, action: "apply", sourceActorUuid: source.uuid });
        }
        const stunned = spec.stunIf === "staggered" ? wasStaggered
            : spec.stunIf === "headOrTorso" ? ["head", "torso"].includes(locations[0]) : true;
        if ("stun" in spec && stunned) await target.rollStunSave({ modifier: spec.stun });
        const from = canvas.tokens?.get(sourceToken);
        const moved = canvas.tokens?.get(token);
        if (spec.push && from && moved) {
            await pushToken({ token: moved, sourcePoint: from.center, distanceMeters: spec.push });
        }
    }

    /* ── Using an ability ───────────────────────────────────────────────── */

    async function choose(actor, specs) {
        if (specs.length < 2) return specs[0];
        const picked = await foundry.applications.api.DialogV2.wait({
            window: { title: specs[0].ability },
            content: `<p>${L("Which")}</p>`,
            buttons: specs.map((spec, i) => ({ action: `use${i}`, label: spec.label ?? spec.ability, callback: () => i })),
            rejectClose: false
        });
        return specs[picked];
    }

    async function toggleInvisible(actor, spec) {
        const current = actor.effects.find(effect => effect.getFlag(moduleId, "invisible"));
        if (current) return current.delete();
        const bonus = (key, value) => ({
            key: `system.skills.${CONFIG.WITCHER.skillMap[key].statKey}.${key}.modifier`, value: String(value), type: "add"
        });
        await actor.createEmbeddedDocuments("ActiveEffect", [{
            name: L("Invisible"),
            img: "icons/svg/invisible.svg",
            changes: [
                bonus("stealth", 10),
                ...[...WEAPON_SKILLS, ...(spec.defence ? DEFENCE_SKILLS : [])].map(key => bonus(key, 5))
            ],
            flags: { [moduleId]: { invisible: spec.defence ? "superior" : "plain" } }
        }]);
    }

    async function useAbility(actor, name) {
        const spec = await choose(actor, specsOf(actor).filter(s => s.ability === name && !isAutomatic(s)));
        if (!spec) return;
        if (spec.self) return toggleInvisible(actor, spec);

        const targets = [...game.user.targets].filter(token => token.actor && token.actor !== actor);
        if (!targets.length) return ui.notifications.warn(L("NoTarget", { name }));
        let dc = spec.save?.dc ?? null;
        let line = dc === null ? "" : L("Difficulty", { dc });
        if (spec.attack) {
            const { base, skills, mod } = spec.attack;
            const bonus = base ?? Math.max(...skills.map(key => actor._readSkillValues(key)?.total ?? 0)) + mod;
            const die = await rollWitcherD10();
            dc = die.total + bonus;
            line = L("Attack", { dice: die.total, bonus, total: dc });
        }
        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor }),
            content: `<div class="dmch-ability"><strong>${esc(spec.label ? `${name} — ${spec.label}` : name)}</strong>`
                + `${line ? `<p>${line}</p>` : ""}</div>`,
            flags: {
                [moduleId]: {
                    [CARD]: {
                        spec, dc,
                        source: actor.uuid,
                        sourceToken: (actor.token ?? actor.getActiveTokens(false, true)[0])?.id ?? null,
                        targets: targets.map(token => ({ uuid: token.document.uuid, token: token.id, name: token.name })),
                        results: {}
                    }
                }
            }
        });
    }

    /* ── The card ───────────────────────────────────────────────────────── */

    const actorAt = async uuid => {
        const document = await fromUuid(uuid);
        return document?.actor ?? document;
    };
    const settling = new Set();

    /** Record a target's roll and apply the ability if it failed. `total` is null for no defence. */
    async function settle({ messageId, index, total }, user) {
        const message = game.messages.get(messageId);
        const card = message?.getFlag(moduleId, CARD);
        const entry = card?.targets[index];
        const key = `${messageId}.${index}`;
        if (!entry || card.results[`r${index}`] || settling.has(key)) return;
        const [source, target] = await Promise.all([actorAt(card.source), actorAt(entry.uuid)]);
        if (!source || !target || !(user.isGM || target.testUserPermission(user, "OWNER"))) return;
        settling.add(key);
        const passed = card.dc !== null && total !== null && total >= card.dc;
        await message.setFlag(moduleId, `${CARD}.results.r${index}`, { total, passed });
        if (passed) return;
        await inflict(card.spec, {
            source, target, message,
            token: entry.token,
            sourceToken: card.sourceToken,
            missedBy: (card.dc ?? 0) - (total ?? 0)
        });
    }

    const channel = `module.${moduleId}`;
    game.socket.on(channel, (data, userId) => {
        if (data?.type === "settle" && game.user.isActiveGM) settle(data, game.users.get(userId)).catch(report);
    });

    async function defend(message, index, skill) {
        const card = message.getFlag(moduleId, CARD);
        const target = await actorAt(card.targets[index].uuid);
        let total = null;
        if (skill) {
            const situational = target.type === "character" ? await askModifier(target, skillLabel(skill)) : 0;
            if (situational === null) return;
            total = (await target.rollSkillCheck(skill, card.dc, { situational }))?.total ?? null;
            if (total === null) return;
        }
        const data = { type: "settle", messageId: message.id, index, total };
        if (game.user.isActiveGM) await settle(data, game.user);
        else game.socket.emit(channel, data);
    }

    function drawCard(message, element) {
        const card = message.getFlag(moduleId, CARD);
        if (!card) return;
        const list = document.createElement("ul");
        list.className = "dmch-ability-targets";
        card.targets.forEach(({ uuid, name }, index) => {
            const row = document.createElement("li");
            const label = document.createElement("span");
            label.textContent = name;
            row.append(label);
            const result = card.results[`r${index}`];
            if (result) {
                const outcome = document.createElement("em");
                outcome.className = result.passed ? "is-safe" : "is-hit";
                outcome.textContent = L(result.passed ? "Safe" : "Hit");
                row.append(outcome);
            } else {
                const document_ = fromUuidSync(uuid);
                const target = document_?.actor ?? document_;
                if (target?.isOwner) {
                    const add = (text, skill) => {
                        const button = document.createElement("button");
                        button.type = "button";
                        button.textContent = text;
                        button.addEventListener("click", () => {
                            row.querySelectorAll("button").forEach(b => { b.disabled = true; });
                            defend(message, index, skill).catch(report)
                                .finally(() => row.querySelectorAll("button").forEach(b => { b.disabled = false; }));
                        });
                        row.append(button);
                    };
                    for (const skill of card.spec.save?.skills ?? []) add(skillLabel(skill), skill);
                    if (card.spec.shield && target.items.some(item => item.type === "shield" && item.system.equipped)) {
                        add(L("Block"), "melee");
                    }
                    if (!card.spec.perPoint) add(L("Suffer"), null);
                }
            }
            list.append(row);
        });
        (element.querySelector(".message-content") ?? element).append(list);
    }

    Hooks.on("renderChatMessageHTML", drawCard);
    Hooks.on("createChatMessage", message => {
        const { token, scene, actor } = message.speaker ?? {};
        // The system's action menu only posts the text of an ability: go on from there.
        if (message.author?.id === game.user.id && message.content.includes("wou-monster-ability")) {
            const monster = game.scenes.get(scene)?.tokens.get(token)?.actor ?? game.actors.get(actor);
            const card = document.createElement("template");
            card.innerHTML = message.content;
            const name = card.content.querySelector(".wou-monster-ability > strong")?.textContent.trim();
            if (monster && name) useAbility(monster, name).catch(report);
        }
        if (!game.user.isActiveGM) return;
        // Nothing to roll against: every target is hit at once.
        const card = message.getFlag(moduleId, CARD);
        if (card?.dc === null) {
            (async () => {
                for (const index of card.targets.keys()) {
                    await settle({ messageId: message.id, index, total: null }, game.user);
                }
            })().catch(report);
        }
        const attacker = message.flags?.[SYSTEM_ID]?.attackerUuid;
        if (attacker) actorAt(attacker).then(monster => reveal(monster)).catch(report);
    });

    /** Attacking ends invisibility; being struck only ends the superior kind. */
    function reveal(actor, onlySuperior = false) {
        const effect = actor?.effects?.find(e => {
            const kind = e.getFlag(moduleId, "invisible");
            return kind && (!onlySuperior || kind === "superior");
        });
        return effect?.delete();
    }

    /* ── By themselves: at the start of a turn ──────────────────────────── */

    async function heal(actor, amount) {
        const { value, max } = hpOf(actor);
        const healed = Math.min(amount, max - value);
        if (healed <= 0) return 0;
        await actor.update({ "system.derivedStats.hp.value": value + healed });
        return healed;
    }

    async function beginTurn(combat, combatant) {
        const { actor, token } = combatant;
        if (!actor) return;
        const { value } = hpOf(actor);
        if (value > 0) {
            const regen = Math.max(0, ...automatic(actor, "regen")
                .filter(spec => !spec.below || value < spec.below).map(spec => spec.regen));
            const healed = regen ? await heal(actor, regen) : 0;
            if (healed) await say(actor, L("Regenerates", { name: esc(actor.name), healed }), { secret: true });
            for (const { morale: [threshold, dc] } of automatic(actor, "morale")) {
                if (value > threshold) continue;
                const result = await actor.rollSkillCheck("courage", dc);
                if (result && result.total < dc) await say(actor, L("Flees", { name: esc(actor.name) }));
            }
        }
        const here = token?.object;
        if (!here) return;
        for (const other of combat.combatants) {
            if (other === combatant || !other.token?.object || other.isDefeated || !(hpOf(other.actor ?? {system: {}}).value > 0)) continue;
            if (other.token.disposition === token.disposition) continue;
            for (const { ability, aura: [statusId, chance] } of automatic(other.actor, "aura")) {
                const distance = distances.separationMetres(other.token.object, here);
                if (distance === null || distance > distances.meleeReachMetres(0) + distances.graceMetres()) continue;
                if (actor.statuses.has(statusId) || actor.system.combat?.statusImmunities?.includes(statusId)) continue;
                const total = await roll("1d100");
                const applies = total <= chance;
                await say(other.actor, `<strong>${esc(ability)}</strong> — ${L(applies ? "ChanceHit" : "ChanceMiss",
                    { name: esc(actor.name), status: statusLabel(statusId), total, chance })}`);
                if (applies) {
                    await emitApplyStatus({ targetUuid: actor.uuid, statusId, action: "apply", sourceActorUuid: other.actor.uuid });
                }
            }
        }
    }

    Hooks.on("combatTurnChange", (combat, prior, current) => {
        if (!game.user.isActiveGM || !isEnabled() || !combat.started) return;
        const back = current.round < prior.round || (current.round === prior.round && current.turn < prior.turn);
        const combatant = combat.combatants.get(current.combatantId);
        if (!back && combatant) beginTurn(combat, combatant).catch(report);
    });

    /* ── By themselves: when a hit wounds ───────────────────────────────── */

    const losses = new Map();   // actor uuid → { amount, time } of its latest wound
    Hooks.on("preUpdateActor", (actor, changes) => {
        const value = foundry.utils.getProperty(changes, "system.derivedStats.hp.value");
        if (value === undefined) return;
        const amount = hpOf(actor).value - value;
        if (amount > 0) losses.set(actor.uuid, { amount, time: Date.now() });
    });

    /** A player's hit is announced before the GM's client has applied it: allow for the delay. */
    async function takeLoss(uuid) {
        const start = Date.now();
        while (Date.now() - start < LOSS_WAIT_MS) {
            const loss = losses.get(uuid);
            losses.delete(uuid);
            if (loss && loss.time > start - LOSS_AGE_MS) return loss.amount;
            await new Promise(resolve => { setTimeout(resolve, 100); });
        }
        return 0;
    }

    async function afterHit({ weaponUuid, targetUuids, damageTypes }) {
        const weapon = weaponUuid ? await fromUuid(weaponUuid) : null;
        const attacker = weapon?.actor;
        if (!attacker) return;
        for (const uuid of targetUuids ?? []) {
            const target = await actorAt(uuid);
            const drains = BITE.test(weapon.name) ? automatic(attacker, "drain") : [];
            const superior = target?.effects?.some(effect => effect.getFlag(moduleId, "invisible") === "superior");
            const melee = weapon.system.weaponType !== "ranged";
            const cuts = damageTypes?.some(type => ["slashing", "piercing"].includes(type));
            const thorns = melee && cuts ? automatic(target, "thorns") : [];
            if (!target || !(drains.length || thorns.length || superior) || !await takeLoss(uuid)) continue;
            if (superior) await reveal(target, true);
            for (const { ability, drain } of drains) {
                const { value, max } = hpOf(attacker);
                const amount = drain === "missing" ? max - value : await roll(drain);
                if (amount <= 0) continue;
                await emitApplyDamage({ targetUuid: uuid, weaponDamage: amount, directHp: true });
                losses.delete(uuid);
                const healed = await heal(attacker, amount);
                await say(attacker, `<strong>${esc(ability)}</strong> — ${L("Drains",
                    { name: esc(attacker.name), target: esc(target.name), amount, healed })}`);
            }
            for (const { ability, thorns: amount } of thorns) {
                await say(target, `<strong>${esc(ability)}</strong> — ${L("Thorns", { name: esc(attacker.name), amount })}`);
                await emitApplyDamage({
                    targetUuid: attacker.uuid, sourceUuid: target.uuid, weaponDamage: amount, damageTypes: ["fire"],
                    locationKey: "torso", locationLabel: game.i18n.localize(config.locationLabelKey("torso")),
                    qualities: ["ablating"]
                });
            }
        }
    }

    Hooks.on("updateChatMessage", (message, changes) => {
        const applied = changes.flags?.[SYSTEM_ID]?.damageAppliedParams;
        if (applied && game.user.isActiveGM && isEnabled()) {
            afterHit(message.getFlag(SYSTEM_ID, "damageAppliedParams")).catch(report);
        }
    });

    /* ── The monster sheet ──────────────────────────────────────────────── */

    return function decorateSheet(root, actor) {
        if (actor?.type !== "monster") return;
        for (const row of root.querySelectorAll(".wdm-ability-row:not([data-dmch-ready])")) {
            row.dataset.dmchReady = "";
            const name = row.querySelector('input[type="text"]')?.value.trim();
            const specs = specsOf(actor).filter(spec => spec.ability === name);
            const actions = row.querySelector(".wdm-row-actions");
            if (!specs.length || !actions || !actor.isOwner) continue;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "dmch-use";
            const icon = document.createElement("i");
            if (isAutomatic(specs[0])) {
                const off = specs.every(spec => spec.off);
                button.classList.toggle("is-off", off);
                button.title = L("AutoHint");
                icon.className = `fa-solid fa-toggle-${off ? "off" : "on"}`;
                button.append(icon, L("Auto"));
                button.addEventListener("click", () => actor.setFlag(moduleId, ABILITIES,
                    specsOf(actor).map(spec => spec.ability === name ? { ...spec, off: !off } : spec)));
            } else {
                button.title = L(specs[0].self ? "SelfHint" : "UseHint");
                icon.className = "fa-solid fa-burst";
                button.append(icon, L("Use"));
                button.addEventListener("click", () => useAbility(actor, name).catch(report));
            }
            actions.prepend(button);
        }
        // Weaknesses hold whole paragraphs: a one-line field hides them.
        for (const input of root.querySelectorAll('.wdm-vuln-row input[name$=".note"]')) {
            const area = document.createElement("textarea");
            area.name = input.name;
            area.value = input.value;
            area.placeholder = input.placeholder;
            area.disabled = input.disabled;
            input.replaceWith(area);
        }
    };
}
