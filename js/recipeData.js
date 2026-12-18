// CSVを読み込み、食材名をキーにしたMapを返す
// 値は料理名の Set（入れた順＝CSVの順を保ち、重複の確認を速くするため）
export async function loadRecipes() {

    // このJavaScriptファイルを基準にCSVの場所を指定する
    // index.html の preload と同じURLになるので、先に読み始めた分がそのまま使われる
    const csvUrl = new URL(
        "../data/ingredient_recipes.csv",
        import.meta.url
    );

    const response = await fetch(csvUrl);

    if (!response.ok) {
        throw new Error(
            `CSVを読み込めませんでした。HTTP状態：${response.status}`
        );
    }

    // CSV全体を文字列として取得する
    const text = await response.text();

    // 先頭にBOMがあれば取り除く
    const csvText = text.replace(/^﻿/, "");

    // 改行で分割し、行の配列にする
    const lines = csvText.split(/\r\n|\n|\r/);

    // 先頭の見出し行を確かめる
    if (lines[0] !== "食材名,料理名") {
        throw new Error(
            "CSVの1行目は「食材名,料理名」にしてください。"
        );
    }

    const recipes = new Map();

    // 2行目（番号1）から読む
    for (let index = 1; index < lines.length; index++) {
        const line = lines[index];

        // 空行は読み飛ばす
        if (line.trim() === "") {
            continue;
        }

        const data = line.split(",");

        // 行番号は1から数える
        const lineNumber = index + 1;

        if (data.length !== 2) {
            throw new Error(
                `CSVの${lineNumber}行目：2列にしてください。`
            );
        }

        const ingredientName = data[0].trim();
        const recipeName = data[1].trim();

        if (ingredientName === "" || recipeName === "") {
            throw new Error(
                `CSVの${lineNumber}行目：食材名または料理名が空欄です。`
            );
        }

        let recipeNames = recipes.get(ingredientName);

        // 未登録の食材なら、空の Set を用意する
        if (recipeNames === undefined) {
            recipeNames = new Set();
            recipes.set(ingredientName, recipeNames);
        }

        // 同じ料理名は Set が1つにまとめる
        recipeNames.add(recipeName);
    }

    if (recipes.size === 0) {
        throw new Error("CSVに料理のデータがありません。");
    }

    return recipes;
}
