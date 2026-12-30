/** The Luck box of the character sheet reads "left / max" instead of the maximum alone. */
export function showLuckLeft(root, actor) {
    const input = root.querySelector(".wcs-stat.is-luck > .wcs-stat-val");
    if (!input) return;
    const { value, max } = actor.system.stats.luck;
    const doc = root.ownerDocument;
    const box = doc.createElement("div");
    box.className = "dmch-luck";
    box.classList.toggle("is-long", Math.max(value, max) > 9);
    const left = doc.createElement("span");
    left.textContent = `${value} /`;
    input.replaceWith(box);
    box.append(left, input);
    // The field edits the natural maximum: when an effect changes it, show the real one until it is pointed at.
    if (Number(input.value) !== max) {
        const real = doc.createElement("span");
        real.className = "dmch-luck-max";
        real.textContent = max;
        box.append(real);
    }
}
