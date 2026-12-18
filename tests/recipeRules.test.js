import { test } from "node:test";
import assert from "node:assert/strict";
import { hasForbiddenChars, isKatakanaName } from "../js/recipeRules.js";

test("全角カタカナと長音だけを食材名として受け付ける", () => {
    for (const ok of ["キャベツ", "ヴィシソワーズ", "コーヒー", "ヶ"]) {
        assert.equal(isKatakanaName(ok), true, ok);
    }
    for (const ng of ["", "きゃべつ", "ｷｬﾍﾞﾂ", "人参", "キャベツ ", "キャ・ベツ", "cabbage"]) {
        assert.equal(isKatakanaName(ng), false, ng);
    }
});

test("半角カンマと改行を禁止文字とする", () => {
    assert.equal(hasForbiddenChars("肉じゃが"), false);
    assert.equal(hasForbiddenChars("鶏、大根"), false);
    for (const ng of ["a,b", "a\nb", "a\rb"]) {
        assert.equal(hasForbiddenChars(ng), true, JSON.stringify(ng));
    }
});

import { normalizeName, toKatakana } from "../js/recipeRules.js";

test("名前をそろえる：半角カナ・ひらがな・前後の空白", () => {
    assert.equal(normalizeName(" ｷｬﾍﾞﾂ "), "キャベツ");
    assert.equal(normalizeName("にんじん"), "ニンジン");
    assert.equal(normalizeName("ｺｰﾋｰ"), "コーヒー");
    assert.equal(normalizeName("人参"), "人参");
    assert.equal(toKatakana("ぶたばら"), "ブタバラ");
});
