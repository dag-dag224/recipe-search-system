import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAliases, loadRecipes } from "../js/recipeData.js";
import { createIngredientResolver } from "../js/ingredientMatching.js";
import { suggestRecipes } from "../js/recipeSuggestion.js";
import { installFetch } from "./helpers.js";

installFetch();
const recipes = await loadRecipes();
const aliases = await loadAliases();

// 小さな表で提案を作る。食材は、先に書いたものほど前に買ったことにする
function suggest(csv, stockNames, options = {}) {
    return suggestRecipes({
        csvRecipes: new Map(Object.entries(csv)),
        aliases,
        ownRecipes: [],
        stockItems: stockNames.map((name, index) => ({
            name,
            boughtAt: new Date(2026, 0, index + 1).toISOString()
        })),
        customCategories: new Map(),
        plannedNames: new Set(),
        lastCookedDates: new Map(),
        recentLimit: "2026-01-01",
        ...options
    });
}

test("普段の書き方の食材名を、CSVの食材名と対応させる", () => {
    const resolve = createIngredientResolver(recipes.keys(), aliases);
    assert.deepEqual([...resolve("豚バラ")], ["ブタバラニク", "ブタニク"]);
    assert.deepEqual([...resolve("冷凍豚こま")], ["ブタコマギレニク", "ブタニク"]);
    // 分類が違うものは、名前の一部が同じでも別の食材にする
    assert.ok(!resolve("トマトソース").has("トマト"));
});

test("使える食材が多い料理、買い足しが少ない料理の順に並べる", () => {
    const result = suggest({
        ブタニク: ["豚丼", "豚汁", "角煮"],
        ダイコン: ["豚汁", "角煮"],
        ゴボウ: ["豚汁"],
        ショウユ: ["角煮"]
    }, ["豚バラ", "大根"]);

    assert.deepEqual(result.map(value => value.name), ["角煮", "豚汁", "豚丼"]);
    assert.deepEqual(result[0].missingSeasonings, ["ショウユ"]);
    assert.deepEqual(result[1].missing, ["ゴボウ"]);
});

test("最近作った料理は後ろに回し、献立にある料理は出さない", () => {
    const result = suggest(
        { ダイコン: ["おでん", "なます", "みそ汁"] },
        ["大根"],
        {
            plannedNames: new Set(["なます"]),
            lastCookedDates: new Map([["おでん", "2026-01-05"]])
        }
    );
    assert.deepEqual(result.map(value => value.name), ["みそ汁", "おでん"]);
});

test("調味料しかないときは提案しない", () => {
    assert.equal(suggest({ ショウユ: ["煮物"] }, ["醤油"]).length, 0);
});

test("自分で書いた食材を、CSVより優先する", () => {
    const [result] = suggest(
        { ダイコン: ["豚汁"] },
        ["大根"],
        { ownRecipes: [{ name: "豚汁", ingredients: ["大根", "里芋"] }] }
    );
    assert.deepEqual(result.missing, ["里芋"]);
});
