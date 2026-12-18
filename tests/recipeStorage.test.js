import { test } from "node:test";
import assert from "node:assert/strict";
import { installLocalStorage } from "./helpers.js";

const KEY = "recipeWeb.additionalRecipes.v1";
const { loadAdditions, saveAdditions } = await import("../js/recipeStorage.js");

test("保存していなければ空", () => {
    installLocalStorage();
    assert.deepEqual(loadAdditions(), []);
});

test("追記し、同じ組は重複させない", () => {
    const data = installLocalStorage();
    saveAdditions([{ ingredientName: "ニラ", recipeName: "ニラ玉" }]);
    saveAdditions([
        { ingredientName: "ニラ", recipeName: "ニラ玉" },
        { ingredientName: "タマゴ", recipeName: "ニラ玉" }
    ]);
    assert.deepEqual(JSON.parse(data.get(KEY)), [
        { ingredientName: "ニラ", recipeName: "ニラ玉" },
        { ingredientName: "タマゴ", recipeName: "ニラ玉" }
    ]);
    assert.equal(loadAdditions().length, 2);
});

test("壊れた保存データは読み込みで知らせる", () => {
    installLocalStorage({ [KEY]: "{壊れている" });
    assert.throws(() => loadAdditions(), /解析できません/);
    installLocalStorage({ [KEY]: JSON.stringify([{ ingredientName: "a,b", recipeName: "x" }]) });
    assert.throws(() => loadAdditions(), /形式が正しくありません/);
});

test("形の正しくないデータは保存しない", () => {
    installLocalStorage();
    assert.throws(() => saveAdditions([{ ingredientName: "ニラ" }]), /形式が正しくありません/);
});

const {
    replaceAdditions,
    clearAdditions,
    groupByRecipe,
    exportAdditionsText,
    parseImportText
} = await import("../js/recipeStorage.js");

const entries = [
    { ingredientName: "ニラ", recipeName: "ニラ玉" },
    { ingredientName: "ジャガイモ", recipeName: "肉じゃが" },
    { ingredientName: "タマゴ", recipeName: "ニラ玉" }
];

test("保存データをまるごと入れかえ・消す", () => {
    const data = installLocalStorage();
    saveAdditions(entries);
    replaceAdditions([entries[1], entries[1]]);
    assert.deepEqual(loadAdditions(), [entries[1]]);
    clearAdditions();
    assert.equal(data.has(KEY), false);
    assert.deepEqual(loadAdditions(), []);
    assert.throws(() => replaceAdditions([{ ingredientName: "a,b", recipeName: "x" }]), /形式/);
});

test("料理ごとにまとめる（最初に追加した順）", () => {
    assert.deepEqual(groupByRecipe(entries), [
        { recipeName: "ニラ玉", ingredients: ["ニラ", "タマゴ"] },
        { recipeName: "肉じゃが", ingredients: ["ジャガイモ"] }
    ]);
});

test("書き出したファイルを読み込むと元に戻る", () => {
    const text = exportAdditionsText(entries, new Date("2026-12-18T00:00:00Z"));
    const data = JSON.parse(text);
    assert.equal(data.format, "recipe-search-system/additional-recipes");
    assert.equal(data.version, 1);
    assert.equal(data.exportedAt, "2026-12-18T00:00:00.000Z");
    assert.deepEqual(
        parseImportText(text),
        [entries[0], entries[2], entries[1]]
    );
    // BOM つきでも読める
    assert.equal(parseImportText("﻿" + text).length, 3);
});

test("このアプリのファイルでなければ読み込まない", () => {
    const cases = [
        ["not json", /読めませんでした/],
        ["[]", /このアプリで書き出した/],
        [JSON.stringify({ format: "x", version: 1, recipes: [] }), /このアプリで書き出した/],
        [JSON.stringify({ format: "recipe-search-system/additional-recipes", version: 2, recipes: [] }), /対応していません/],
        [JSON.stringify({ format: "recipe-search-system/additional-recipes", version: 1, recipes: [{ recipeName: "a,b", ingredients: ["ニラ"] }] }), /形が正しくありません/],
        [JSON.stringify({ format: "recipe-search-system/additional-recipes", version: 1, recipes: [{ recipeName: "x" }] }), /形が正しくありません/]
    ];
    for (const [text, message] of cases) {
        assert.throws(() => parseImportText(text), message, text);
    }
});
