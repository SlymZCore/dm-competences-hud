/** 3D dice for the system's d10 checks.
 *
 * The system rolls its d10 quietly and only posts the written result, so Dice So Nice has
 * nothing to show. The dice are read back from the card, and thrown just before it appears.
 */

const DICE = ".wdm-roll-dice > span";
const LONGEST_THROW_MS = 8000;   // never hold a card back for longer, whatever happens to the animation

/** One throw: a die that was rolled again is followed by the next one. */
function throwOf(values) {
    return {
        dice: [new foundry.dice.terms.Die({
            number: 1,
            faces: 10,
            results: values.map((result, i) => ({ result, active: true, exploded: i < values.length - 1 }))
        })]
    };
}

async function throwDice(values, messageData, messageMode) {
    // Created by Dice So Nice some time after the game is ready.
    if (!game.dice3d?.animateRoll || !values.length || !values.every(value => value >= 1 && value <= 10)) return;
    try {
        await Promise.race([
            game.dice3d.animateRoll(throwOf(values), messageData, { messageMode }),
            new Promise(resolve => { setTimeout(resolve, LONGEST_THROW_MS); })
        ]);
    } catch (error) {
        console.warn("dm-competences-hud | 3D dice unavailable", error);
    }
}

function diceOnCard(content) {
    if (!content?.includes?.("wdm-roll-dice")) return [];
    const card = document.createElement("template");
    card.innerHTML = content;
    return Array.from(card.content.querySelectorAll(DICE), die => Math.abs(Number(die.textContent.replace("−", "-"))));
}

export function setupDice3d() {
    if (!game.modules.get("dice-so-nice")?.active) return;

    const { ChatMessage } = foundry.documents;
    const { create } = ChatMessage;
    ChatMessage.create = async function (data, operation) {
        const values = data?.rolls?.length ? [] : diceOnCard(data?.content);
        if (values.length) {
            await throwDice(values, { speaker: data.speaker, author: game.user.id }, operation?.messageMode);
        }
        return create.call(this, data, operation);
    };

    // The answer to an attack has no card of its own: it is written on the attacker's.
    const proto = CONFIG.Actor.documentClass.prototype;
    for (const method of ["defendWith", "defendBySkill"]) {
        const original = proto[method];
        proto[method] = async function (...args) {
            const result = await original.apply(this, args);
            if (result?.dice?.length && !result.message) {
                throwDice(result.dice.map(die => die.value), { speaker: ChatMessage.getSpeaker({ actor: this }) });
            }
            return result;
        };
    }
}
