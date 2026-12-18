import { test } from "node:test";
import assert from "node:assert/strict";
import {
    RecipeSearch,
    splitIngredientNames,
    splitLastIngredient,
    toKatakana
} from "../js/recipeSearch.js";

// 小さな表で並び順を確かめる
function sample() {
    return new RecipeSearch(new Map([
        ["キャベツ", new Set(["ロールキャベツ", "回鍋肉", "野菜炒め"])],
        ["ニンジン", new Set(["野菜炒め", "きんぴら", "回鍋肉"])],
        ["ピーマン", new Set(["回鍋肉", "青椒肉絲"])],
        ["タマネギ", new Set(["オニオンスープ"])],
        ["ナガネギ", new Set(["ねぎま"])]
    ]));
}

test("区切り文字で分け、空と重複を除く", () => {
    assert.deepEqual(splitIngredientNames("キャベツ,ニンジン"), ["キャベツ", "ニンジン"]);
    assert.deepEqual(
        splitIngredientNames(" キャベツ、、ニンジン　ニンジン，ピーマン "),
        ["キャベツ", "ニンジン", "ピーマン"]
    );
    assert.deepEqual(splitIngredientNames(",, "), []);
});

test("最後の食材と、その前を分ける", () => {
    assert.deepEqual(splitLastIngredient("キャベツ,にん"), { before: "キャベツ,", last: "にん" });
    assert.deepEqual(splitLastIngredient("にん"), { before: "", last: "にん" });
    assert.deepEqual(splitLastIngredient("キャベツ,"), { before: "キャベツ,", last: "" });
});

test("ひらがなだけをカタカナに直す", () => {
    assert.equal(toKatakana("にんじんゔー"), "ニンジンヴー");
    assert.equal(toKatakana("人参abc"), "人参abc");
});

test("多く使う料理 → 先に入れた食材 → 見つけた順に並べる", () => {
    const { total, results } = sample().searchByIngredients(["キャベツ", "ニンジン", "ピーマン"], 50);
    assert.equal(total, 5);
    assert.deepEqual(results.map(r => r.recipeName), [
        "回鍋肉", "野菜炒め", "ロールキャベツ", "きんぴら", "青椒肉絲"
    ]);
    assert.deepEqual(results[0].matchedIngredients, ["キャベツ", "ニンジン", "ピーマン"]);
    assert.deepEqual(results[1].matchedIngredients, ["キャベツ", "ニンジン"]);
});

test("上限で切っても総数は全件", () => {
    const { total, results } = sample().searchByIngredients(["キャベツ", "ニンジン"], 2);
    assert.equal(total, 4);
    assert.equal(results.length, 2);
});

test("登録されていない食材は無視する", () => {
    const search = sample();
    assert.equal(search.searchByIngredients(["ソンザイシナイ"], 50).total, 0);
    assert.equal(search.searchByIngredients(["ソンザイシナイ", "タマネギ"], 50).total, 1);
    assert.equal(search.hasIngredient("タマネギ"), true);
    assert.equal(search.hasIngredient("ソンザイシナイ"), false);
});

test("入力候補：前から一致 → 途中に含む、料理の多い順", () => {
    const search = sample();
    assert.deepEqual(
        search.suggestIngredients("ねぎ").map(s => s.ingredientName),
        ["タマネギ", "ナガネギ"]
    );
    assert.deepEqual(search.suggestIngredients("な").map(s => s.ingredientName), ["ナガネギ"]);
    assert.deepEqual(search.suggestIngredients("キャ", ["キャベツ"]), []);
    assert.deepEqual(search.suggestIngredients("  "), []);
    assert.equal(search.suggestIngredients("ン", [], 2).length, 2);
});

test("追加の確認：重複を除き、登録済みの組は追加しない", () => {
    const entries = sample().prepareAddition(" 回鍋肉 ", "キャベツ,ニラ,ニラ");
    assert.deepEqual(entries, [{ ingredientName: "ニラ", recipeName: "回鍋肉" }]);
});

test("追加の確認：入力の誤りを知らせる", () => {
    const search = sample();
    const cases = [
        ["", "キャベツ", /料理名と材料名/],
        ["a,b", "キャベツ", /半角カンマや改行/],
        ["料理", "キャベツ\nニンジン", /改行せず/],
        ["料理", " , ", /1つ以上/],
        ["料理", "キャベツ、ニンジン", /「、」ではなく/],
        ["料理", "キャ・ベツ", /カタカナかひらがな/]
    ];
    for (const [name, ingredients, message] of cases) {
        assert.throws(() => search.prepareAddition(name, ingredients), message, name + ingredients);
    }
});

test("追加の反映：新しい食材も料理も検索に出る", () => {
    const search = sample();
    search.applyAdditions([
        { ingredientName: "ニラ", recipeName: "ニラ玉" },
        { ingredientName: "キャベツ", recipeName: "ニラ玉" },
        { ingredientName: "キャベツ", recipeName: "回鍋肉" }
    ]);
    assert.equal(search.hasIngredient("ニラ"), true);
    const { results } = search.searchByIngredients(["キャベツ"], 50);
    assert.deepEqual(results.map(r => r.recipeName), ["ロールキャベツ", "回鍋肉", "野菜炒め", "ニラ玉"]);
});

test("追加分を入れかえると、元のCSVの分は残り、追加分だけ変わる", () => {
    const search = sample();
    search.applyAdditions([{ ingredientName: "ニラ", recipeName: "ニラ玉" }]);
    const recipesRef = search.recipes;

    search.setAdditions([{ ingredientName: "キャベツ", recipeName: "コールスロー" }]);

    assert.equal(search.recipes, recipesRef, "同じ Map のまま入れかえる");
    assert.equal(search.hasIngredient("ニラ"), false);
    assert.deepEqual(
        [...search.recipes.get("キャベツ")],
        ["ロールキャベツ", "回鍋肉", "野菜炒め", "コールスロー"]
    );

    search.setAdditions([]);
    assert.deepEqual([...search.recipes.get("キャベツ")], ["ロールキャベツ", "回鍋肉", "野菜炒め"]);
});

test("元のCSVにある組み合わせかを見分ける", () => {
    const search = sample();
    search.applyAdditions([{ ingredientName: "ニラ", recipeName: "回鍋肉" }]);
    assert.equal(search.isBaseEntry({ ingredientName: "キャベツ", recipeName: "回鍋肉" }), true);
    assert.equal(search.isBaseEntry({ ingredientName: "ニラ", recipeName: "回鍋肉" }), false);
    assert.equal(search.isBaseEntry({ ingredientName: "ソンザイシナイ", recipeName: "x" }), false);
});

test("入力の確認だけをする（表は変えない）", () => {
    const search = sample();
    assert.deepEqual(
        search.parseRecipeInput(" 回鍋肉 ", "キャベツ, ニラ ,ニラ"),
        { name: "回鍋肉", ingredients: ["キャベツ", "ニラ"] }
    );
    assert.equal(search.hasIngredient("ニラ"), false);
});

test("読み込んだデータが検索に使える形かを見分ける", () => {
    const search = sample();
    assert.equal(search.isUsableEntry({ ingredientName: "ニラ", recipeName: "ニラ玉" }), true);
    for (const entry of [
        null,
        { ingredientName: "にら", recipeName: "ニラ玉" },
        { ingredientName: "ニラ", recipeName: " ニラ玉" },
        { ingredientName: "ニラ", recipeName: "" },
        { ingredientName: "ニラ", recipeName: "a,b" },
        { ingredientName: "ニラ" }
    ]) {
        assert.equal(search.isUsableEntry(entry), false, JSON.stringify(entry));
    }
});
