const LOWERED = "dmch-dock-lowered";

let button = null;

/** Reflect the saved position. The system measures the bar itself, so the sidebar,
 *  notifications and other HUD parts follow its new height on their own. */
export function applyDock(lowered) {
    document.body.classList.toggle(LOWERED, lowered);
    if (!button) return;
    const label = game.i18n.localize(lowered ? "DMCH.Dock.Raise" : "DMCH.Dock.Lower");
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-expanded", String(!lowered));
    button.firstElementChild.className = `fa-solid fa-chevron-${lowered ? "up" : "down"}`;
}

export function mountDockButton(dock, { lowered, toggle }) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "dmch-dock-toggle";
    button.append(document.createElement("i"));
    button.addEventListener("click", () => {
        toggle();
        button.blur();   // otherwise Space, which pauses the game, would press it again
    });
    dock.append(button);
    applyDock(lowered);
}
