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
