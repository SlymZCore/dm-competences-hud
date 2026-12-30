// node --test
import test from "node:test";
import assert from "node:assert/strict";
import { createMatcher, normalize, statFromTag } from "../scripts/stats.mjs";

const NAMES = {
    int: ["int", "INT", "Intelligence"],
    ref: ["ref", "RÉF", "Réflexes"],
    body: ["body", "COR", "CORPS"],
    will: ["will", "VOL", "Volonté"]
};
const find = (query, stat = null) => (rowStat, skill) => createMatcher(query, stat, NAMES)(rowStat, skill);

test("stat tags printed by the system resolve to their key", () => {
    assert.equal(statFromTag("BOD"), "body");
    assert.equal(statFromTag("WILL"), "will");
    assert.equal(statFromTag("LUC"), "luck");
    assert.equal(statFromTag("NONE"), null);
    assert.equal(statFromTag(undefined), null);
});

test("accents and case are ignored", () => {
    assert.equal(normalize(" Mêlée "), "melee");
    assert.ok(find("melee")("ref", "Mêlée"));
});

test("an exact stat name keeps that stat only", () => {
    assert.ok(find("int")("int", "Négoce"));
    assert.ok(!find("int")("will", "Intimidation"));
    assert.ok(find("volonte")("will", "Courage"));
});

test("a partial query matches skill names and stat names", () => {
    assert.ok(find("inti")("will", "Intimidation"));
    assert.ok(find("volon")("will", "Courage"));
    assert.ok(!find("volon")("int", "Négoce"));
});

test("the stat button combines with the text", () => {
    assert.ok(find("", "ref")("ref", "Esquive"));
    assert.ok(!find("", "ref")("int", "Négoce"));
    assert.ok(!find("co", "will")("int", "Connaissance des monstres"));
    assert.ok(find("co", "will")("will", "Courage"));
});
