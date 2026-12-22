import { test } from "node:test";
import assert from "node:assert/strict";
import { getCategory, toIngredientKey } from "../js/ingredientCategory.js";

test("食材を売り場の分類に分ける", () => {
    const cases = {
        "もやし": "野菜・果物",
        "豚バラ": "肉",
        "ブタバラニク": "肉",
        "塩鯖": "魚・海藻",
        "牛乳": "卵・乳製品",
        "卵豆腐": "豆腐・豆類",
        "冷凍うどん": "米・麺・パン・粉",
        "鶏ガラスープ": "調味料",
        "トマトソース": "調味料",
        "洗剤": "その他"
    };

    for (const [name, expected] of Object.entries(cases)) {
        assert.equal(getCategory(name), expected, name);
    }
});

test("自分で選び直した分類を優先する", () => {
    const custom = new Map([[toIngredientKey("もやし"), "その他"]]);
    assert.equal(getCategory("モヤシ", custom), "その他");
});
