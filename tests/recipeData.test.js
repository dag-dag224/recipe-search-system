import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRecipes } from "../js/recipeData.js";
import { isKatakanaName, hasForbiddenChars } from "../js/recipeRules.js";
import { installFetch } from "./helpers.js";

test("同梱のCSVが読めて、決まりを守っている", async () => {
    installFetch();
    const recipes = await loadRecipes();
    assert.ok(recipes.size > 300, `食材が少なすぎる：${recipes.size}`);
    for (const [ingredient, names] of recipes) {
        assert.ok(isKatakanaName(ingredient), `全角カタカナでない食材名：${ingredient}`);
        assert.ok(names.size > 0);
        for (const name of names) {
            assert.ok(!hasForbiddenChars(name), name);
        }
    }
});

test("BOM・CRLF・空行・重複を扱える", async () => {
    installFetch("﻿食材名,料理名\r\nキャベツ,ロールキャベツ\r\n\r\nキャベツ,ロールキャベツ\r\nキャベツ,お好み焼き\r\n");
    const recipes = await loadRecipes();
    assert.deepEqual([...recipes.get("キャベツ")], ["ロールキャベツ", "お好み焼き"]);
});

test("形の崩れたCSVは行番号つきで知らせる", async () => {
    const cases = [
        ["食材,料理\nキャベツ,a", /1行目/],
        ["食材名,料理名\nキャベツ,a\nキャベツ,a,b", /3行目：2列/],
        ["食材名,料理名\n,a", /2行目：食材名または料理名が空欄/],
        ["食材名,料理名\n", /料理のデータがありません/]
    ];
    for (const [text, message] of cases) {
        installFetch(text);
        await assert.rejects(loadRecipes(), message);
    }
    installFetch("", 404);
    await assert.rejects(loadRecipes(), /HTTP状態：404/);
});
