import { hasForbiddenChars } from "./recipeRules.js";

// このアプリ専用の保存名
const STORAGE_KEY = "recipeWeb.additionalRecipes.v1";

// 保存データの形式が正しいか確認する
function isValidEntry(entry) {
    return (
        entry !== null
        && typeof entry === "object"
        && typeof entry.ingredientName === "string"
        && typeof entry.recipeName === "string"
        && entry.ingredientName.trim() !== ""
        && entry.recipeName.trim() !== ""
        && !hasForbiddenChars(entry.ingredientName)
        && !hasForbiddenChars(entry.recipeName)
    );
}

// 保存済みの追加レシピを読み込む
export function loadAdditions() {
    let savedText;

    try {
        savedText = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
        throw new Error(
            "保存データを読み込めませんでした。"
            + "ブラウザーの保存設定を確認してください。"
        );
    }

    // 一度も保存していない場合
    if (savedText === null) {
        return [];
    }

    let entries;

    try {
        // 保存した文字列を、配列やオブジェクトへ戻す
        entries = JSON.parse(savedText);
    } catch (error) {
        throw new Error("保存されたレシピデータを解析できませんでした。");
    }

    if (!Array.isArray(entries) || !entries.every(isValidEntry)) {
        throw new Error("保存されたレシピデータの形式が正しくありません。");
    }

    return entries;
}

// 食材名と料理名の組で重複を除く（先に出たものを残し、順は保つ）
export function uniqueEntries(entries) {
    const seen = new Set();
    const result = [];

    for (const entry of entries) {
        const pair = JSON.stringify([entry.ingredientName, entry.recipeName]);

        if (seen.has(pair)) {
            continue;
        }

        seen.add(pair);
        result.push({
            ingredientName: entry.ingredientName,
            recipeName: entry.recipeName
        });
    }

    return result;
}

// 配列を文字列に変換して保存する
function writeAdditions(entries) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
    } catch (error) {
        throw new Error(
            "レシピを保存できませんでした。"
            + "保存容量やブラウザーの保存設定を確認してください。"
        );
    }
}

// 新しい追加レシピを、既存の保存データに追記する
export function saveAdditions(newEntries) {
    if (!Array.isArray(newEntries) || !newEntries.every(isValidEntry)) {
        throw new Error("追加するレシピデータの形式が正しくありません。");
    }

    if (newEntries.length === 0) {
        return;
    }

    writeAdditions(uniqueEntries([...loadAdditions(), ...newEntries]));
}

// 保存データをまるごと入れかえる（追加したレシピを消したり直したりしたとき）
export function replaceAdditions(entries) {
    if (!Array.isArray(entries) || !entries.every(isValidEntry)) {
        throw new Error("保存するレシピデータの形式が正しくありません。");
    }

    writeAdditions(uniqueEntries(entries));
}

// 保存データを消す（壊れて読めなくなったときの立て直しに使う）
export function clearAdditions() {
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
        throw new Error(
            "保存データを消せませんでした。"
            + "ブラウザーの保存設定を確認してください。"
        );
    }
}

// 書き出すファイルの種類（読み込むときに、このアプリのファイルか確かめる）
const EXPORT_FORMAT = "recipe-search-system/additional-recipes";

// 追加したレシピを、料理ごとにまとめる
// 戻り値：[{ recipeName, ingredients: [食材名…] }]（最初に追加した順）
export function groupByRecipe(entries) {
    const groups = new Map();

    for (const entry of entries) {
        if (!groups.has(entry.recipeName)) {
            groups.set(entry.recipeName, []);
        }

        groups.get(entry.recipeName).push(entry.ingredientName);
    }

    return [...groups].map(([recipeName, ingredients]) => ({
        recipeName,
        ingredients
    }));
}

// 書き出すファイルの中身（JSON の文字列）を作る
// 人が読んでも分かるよう、料理ごとにまとめる
export function exportAdditionsText(entries, now = new Date()) {
    return JSON.stringify({
        format: EXPORT_FORMAT,
        version: 1,
        exportedAt: now.toISOString(),
        recipes: groupByRecipe(entries)
    }, null, 2) + "\n";
}

// 読み込んだファイルの中身を、保存データの形（[{ ingredientName, recipeName }]）にする
// 形が違えば、利用者向けの文で Error を投げる
export function parseImportText(text) {
    let data;

    try {
        data = JSON.parse(text.replace(/^﻿/, ""));
    } catch (error) {
        throw new Error("ファイルを読めませんでした。書き出したJSONファイルを選んでください。");
    }

    if (
        data === null
        || typeof data !== "object"
        || data.format !== EXPORT_FORMAT
        || !Array.isArray(data.recipes)
    ) {
        throw new Error("このアプリで書き出したファイルではありません。");
    }

    if (data.version !== 1) {
        throw new Error("このファイルの形式には対応していません。アプリを最新にしてください。");
    }

    const entries = [];

    for (const recipe of data.recipes) {
        if (
            recipe === null
            || typeof recipe !== "object"
            || !Array.isArray(recipe.ingredients)
        ) {
            throw new Error("ファイルの中身の形が正しくありません。");
        }

        for (const ingredientName of recipe.ingredients) {
            const entry = { ingredientName, recipeName: recipe.recipeName };

            if (!isValidEntry(entry)) {
                throw new Error("ファイルの中身の形が正しくありません。");
            }

            entries.push(entry);
        }
    }

    return uniqueEntries(entries);
}
