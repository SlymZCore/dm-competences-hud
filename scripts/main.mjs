import { STATS, STAT_COLORS } from "./stats.mjs";
import { watch } from "./skills.mjs";
import { setupDice3d } from "./dice3d.mjs";
import { applyDock, mountDockButton } from "./dock.mjs";
import { showLuckLeft } from "./luck.mjs";
import { setupMonsters } from "./monsters.mjs";
import {
    restoreBranchText, showProfessionTexts, unfoldProfessionPanel, unfoldProfessionSheets
} from "./profession.mjs";
import { askModifier, setupRolls } from "./rolls.mjs";
import { setupStunSaves } from "./stun.mjs";

const MODULE_ID = "dm-competences-hud";
const SYSTEM_ID = "witcher-ttrpg-death-march";
const DOCK_SETTING = "dockLowered";
const TEXT_SETTING = "textSize";
const SIDE_SETTING = "sheetSideColumn";
const ASK_SETTING = "askBeforeRoll";
const STUN_SETTING = "autoStunSave";
const MONSTER_SETTING = "autoMonsters";
const HUD_WAIT_MS = 30_000;
const BRANCHES_ID = "dm-professions-modulaires";

const colorSetting = stat => `color.${stat}`;
const isLowered = () => game.settings.get(MODULE_ID, DOCK_SETTING);
const toggleDock = () => game.settings.set(MODULE_ID, DOCK_SETTING, !isLowered());

function applyLook() {
    document.body.classList.toggle("dmch-side-column", game.settings.get(MODULE_ID, SIDE_SETTING));
    const id = `${MODULE_ID}-look`;
    let style = document.getElementById(id);
    if (!style) {
        style = document.createElement("style");
        style.id = id;
        document.head.append(style);
    }
    const rules = STATS.map(stat => {
        const color = String(game.settings.get(MODULE_ID, colorSetting(stat)) || STAT_COLORS[stat]);
        return `--dmch-${stat}: ${color};`;
    });
    rules.push(`--dmch-text: ${game.settings.get(MODULE_ID, TEXT_SETTING)};`);
    style.textContent = `:root { ${rules.join(" ")} }`;
}

function registerSettings() {
    game.settings.register(MODULE_ID, DOCK_SETTING, {
        scope: "client", config: false, type: Boolean, default: false, onChange: applyDock
    });
    game.settings.register(MODULE_ID, ASK_SETTING, {
        name: "DMCH.Setting.AskRoll", hint: "DMCH.Setting.AskRollHint",
        scope: "client", config: true, type: Boolean, default: true
    });
    game.settings.register(MODULE_ID, STUN_SETTING, {
        name: "DMCH.Setting.AutoStun", hint: "DMCH.Setting.AutoStunHint",
        scope: "world", config: true, type: Boolean, default: true
    });
    game.settings.register(MODULE_ID, MONSTER_SETTING, {
        name: "DMCH.Setting.AutoMonsters", hint: "DMCH.Setting.AutoMonstersHint",
        scope: "world", config: true, type: Boolean, default: true
    });
    game.settings.register(MODULE_ID, TEXT_SETTING, {
        name: "DMCH.Setting.TextSize", hint: "DMCH.Setting.TextSizeHint",
        scope: "client", config: true, type: Number, range: { min: 1, max: 1.5, step: 0.05 }, default: 1.15,
        onChange: applyLook
    });
    game.settings.register(MODULE_ID, SIDE_SETTING, {
        name: "DMCH.Setting.SideColumn", hint: "DMCH.Setting.SideColumnHint",
        scope: "client", config: true, type: Boolean, default: true, onChange: applyLook
    });
    const { ColorField } = foundry.data.fields;
    for (const stat of STATS) {
        game.settings.register(MODULE_ID, colorSetting(stat), {
            name: game.i18n.format("DMCH.Setting.Color", { stat: game.i18n.localize(`DMCH.Stat.${stat}`) }),
            hint: "DMCH.Setting.ColorHint",
            scope: "client",
            config: true,
            type: new ColorField({ required: true, nullable: false, initial: STAT_COLORS[stat] }),
            default: STAT_COLORS[stat],
            onChange: applyLook
        });
    }
}

/** The system builds its HUD around "ready", some parts only if enabled: wait for each one. */
function whenPresent(id, callback) {
    const deadline = Date.now() + HUD_WAIT_MS;
    const check = () => {
        const element = document.getElementById(id);
        if (element) callback(element);
        else if (Date.now() < deadline) setTimeout(check, 250);
    };
    check();
}

Hooks.once("init", () => {
    if (game.system.id !== SYSTEM_ID) return;
    game.keybindings.register(MODULE_ID, "toggleDock", {
        name: "DMCH.Dock.Key",
        editable: [{ key: "KeyB", modifiers: ["Shift"] }],
        onDown: () => {
            toggleDock();
            return true;
        }
    });
    let readTree = null;
    let decorateMonster = null;
    Hooks.on("renderActorSheetV2", (sheet, element) => {
        watch(element, root => {
            if (readTree) restoreBranchText(root, sheet.actor, readTree);
            showProfessionTexts(root, sheet.actor);
            showLuckLeft(root, sheet.actor);
            decorateMonster?.(root, sheet.actor);
        });
    });
    // Translations, used in the setting names, are only loaded from here on.
    Hooks.once("i18nInit", registerSettings);
    Hooks.once("ready", () => {
        applyLook();
        unfoldProfessionSheets();
        setupDice3d();
        setupStunSaves(MODULE_ID, () => game.settings.get(MODULE_ID, STUN_SETTING));
        setupRolls(MODULE_ID, () => game.settings.get(MODULE_ID, ASK_SETTING))
            .catch(error => console.error(`${MODULE_ID} | Roll options unavailable`, error));
        setupMonsters({
            moduleId: MODULE_ID,
            isEnabled: () => game.settings.get(MODULE_ID, MONSTER_SETTING),
            askModifier: (actor, title) => game.settings.get(MODULE_ID, ASK_SETTING) ? askModifier(actor, title) : 0
        }).then(decorate => { decorateMonster = decorate; })
            .catch(error => console.error(`${MODULE_ID} | Monster abilities unavailable`, error));
        if (game.modules.get(BRANCHES_ID)?.active) {
            import(new URL(`../../${BRANCHES_ID}/scripts/model.mjs`, import.meta.url))
                .then(model => { readTree = model.readTree; })
                .catch(error => console.warn(`${MODULE_ID} | Extra branches stay in plain text`, error));
        }
        import(new URL(`../../../systems/${SYSTEM_ID}/module/chrome/lib/actor.js`, import.meta.url))
            .then(({ getPanelActor }) => whenPresent("wou-character", panel => watch(panel, root => {
                unfoldProfessionPanel(root);
                showProfessionTexts(root, getPanelActor("character"));
            })))
            .catch(error => console.error(`${MODULE_ID} | HUD character panel unavailable`, error));
        whenPresent("wou-skills-pop", watch);
        whenPresent("wou-dock", dock => mountDockButton(dock, { lowered: isLowered(), toggle: toggleDock }));
    });
});
