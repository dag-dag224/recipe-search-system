import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadAliases, loadRecipes } from "../js/recipeData.js";
import { normalizeName } from "../js/recipeRules.js";
import { RecipeSearch } from "../js/recipeSearch.js";
import { installFetch } from "./helpers.js";

installFetch();
const recipes = await loadRecipes();
const aliases = await loadAliases();

test("読み替え表：行き先の食材が登録されていて、別名が重ならない", async () => {
    const text = await readFile(new URL("../data/ingredient_aliases.csv", import.meta.url), "utf8");
    const rows = text.trim().split(/\r?\n/).slice(1).map(line => line.split(","));
    const seen = new Map();

    for (const [alias, target] of rows) {
        const key = normalizeName(alias);
        assert.ok(recipes.has(target), `「${alias}」の行き先「${target}」が食材にない`);
        assert.ok(!recipes.has(key), `「${alias}」は食材名そのもの（読み替え不要）`);
        assert.ok(!seen.has(key) || seen.get(key) === target, `「${alias}」が2つの食材に読み替えられている`);
        assert.ok(!seen.has(key), `「${alias}」が2回書かれている`);
        seen.set(key, target);
    }

    assert.equal(aliases.size, rows.length);
});

test("打った名前を食材名に直す", () => {
    const search = new RecipeSearch(new Map(recipes), aliases);
    const cases = {
        "人参": "ニンジン",
        "にんじん": "ニンジン",
        "ｷｬﾍﾞﾂ": "キャベツ",
        "豚バラ": "ブタバラニク",
        "ぶたばら": "ブタバラニク",
        "玉ねぎ": "タマネギ",
        "さけ": "サケ",
        "酒": "リョウリシュ",
        "ご飯": "ハクマイ",
        "ソンザイシナイ": "ソンザイシナイ",
        "鰻丼": "鰻丼"
    };
    for (const [typed, expected] of Object.entries(cases)) {
        assert.equal(search.resolveIngredientName(typed), expected, typed);
    }
});

test("別名でも候補が出る", () => {
    const search = new RecipeSearch(new Map(recipes), aliases);
    const names = text => search.suggestIngredients(text, [], 6).map(s => s.ingredientName);
    assert.ok(names("人").includes("ニンジン"));
    assert.ok(names("豚").includes("ブタニク"));
    assert.equal(names("玉ねぎ")[0], "タマネギ");
    // 前から一致する食材名が、別名より先に来る
    assert.deepEqual(names("にん").slice(0, 2).sort(), ["ニンジン", "ニンニク"].sort());
    // 入れ済みの食材は、別名でも出さない
    assert.ok(!search.suggestIngredients("人", ["ニンジン"]).some(s => s.ingredientName === "ニンジン"));
});

test("追加するときも、ひらがな・漢字の材料を食材名に直す", () => {
    const search = new RecipeSearch(new Map(recipes), aliases);
    assert.deepEqual(
        search.parseRecipeInput("肉じゃが", "じゃが芋,にんじん,ニンジン,豚こま"),
        { name: "肉じゃが", ingredients: ["ジャガイモ", "ニンジン", "ブタコマギレニク"] }
    );
    assert.throws(() => search.parseRecipeInput("x", "鰻丼"), /カタカナかひらがな/);
});
