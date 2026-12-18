import { test } from "node:test";
import assert from "node:assert/strict";
import { installLocalStorage } from "./helpers.js";

const {
    addRecentSearch,
    clearRecentSearches,
    loadFavorites,
    loadRecentSearches,
    toggleFavorite
} = await import("../js/preferences.js");

test("お気に入りに入れて、外す", () => {
    installLocalStorage();
    assert.equal(toggleFavorite("ポトフ"), true);
    assert.equal(toggleFavorite("豚汁"), true);
    assert.deepEqual(loadFavorites(), ["ポトフ", "豚汁"]);
    assert.equal(toggleFavorite("ポトフ"), false);
    assert.deepEqual(loadFavorites(), ["豚汁"]);
});

test("最近の検索は新しい順に5件まで、同じものは1つ", () => {
    installLocalStorage();
    for (const names of [["キャベツ"], ["ミソ"], ["キャベツ"], ["ア"], ["イ"], ["ウ"], ["エ"]]) {
        addRecentSearch(names);
    }
    assert.deepEqual(loadRecentSearches(), ["エ", "ウ", "イ", "ア", "キャベツ"]);
    addRecentSearch(["キャベツ", "ニンジン"]);
    assert.equal(loadRecentSearches()[0], "キャベツ,ニンジン");
    clearRecentSearches();
    assert.deepEqual(loadRecentSearches(), []);
});

test("壊れたデータは空として扱う", () => {
    installLocalStorage({
        "recipeWeb.favorites.v1": "{壊れ",
        "recipeWeb.recentSearches.v1": JSON.stringify(["キャベツ", 3, null, ""])
    });
    assert.deepEqual(loadFavorites(), []);
    assert.deepEqual(loadRecentSearches(), ["キャベツ"]);
});
