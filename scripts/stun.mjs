/** Stun saves rolled by themselves.
 *
 * On a damaging hit to the head or torso, the system only adds a "Roll Stun Save" button
 * per target to the attack card. The active GM's client rolls it instead of waiting.
 */

const BUTTON = 'button[data-action="wdm-stun-save"]';
const FLAG = "stunSaves";   // how many of the card's buttons have been rolled

const rolled = (message, moduleId) => message.getFlag(moduleId, FLAG) ?? 0;

export function setupStunSaves(moduleId, isEnabled) {
    /* The card keeps changing while the hit resolves: count at once, before the flag is saved. */
    const counts = new Map();

    const check = async message => {
        if (!game.user.isActiveGM || !isEnabled() || !message.content?.includes("wdm-stun-save")) return;
        const card = document.createElement("template");
        card.innerHTML = message.content;
        const buttons = [...card.content.querySelectorAll(BUTTON)];
        const done = Math.max(counts.get(message.id) ?? 0, rolled(message, moduleId));
        if (buttons.length <= done) return;
        counts.set(message.id, buttons.length);
        await message.setFlag(moduleId, FLAG, buttons.length);
        for (const { dataset } of buttons.slice(done)) {
            const target = await fromUuid(dataset.targetUuid);
            const actor = target?.actor ?? target;
            await actor?.rollStunSave?.({ modifier: Number.parseInt(dataset.stunMod, 10) || 0 });
        }
    };
    const report = error => console.error(`${moduleId} | Stun save not rolled`, error);

    Hooks.on("createChatMessage", message => { check(message).catch(report); });
    Hooks.on("updateChatMessage", (message, changes) => {
        if ("content" in changes) check(message).catch(report);
    });
    Hooks.on("renderChatMessageHTML", (message, element) => {
        const done = rolled(message, moduleId);
        [...element.querySelectorAll(BUTTON)].slice(0, done).forEach(button => button.remove());
    });
}
