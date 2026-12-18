import { normalizeName } from "./recipeRules.js";

// 2列のCSV（1行目は見出し）を読み、[{ first, second, lineNumber }] を返す
// 形が崩れていれば、行番号つきの Error を投げる
// label：エラー文に出すファイルの呼び名
async function loadTwoColumnCsv(fileName, header, label) {

    // このJavaScriptファイルを基準にCSVの場所を指定する
    // index.html の preload と同じURLになるので、先に読み始めた分がそのまま使われる
    const csvUrl = new URL(`../data/${fileName}`, import.meta.url);

    const response = await fetch(csvUrl);

    if (!response.ok) {
        throw new Error(
            `${label}を読み込めませんでした。HTTP状態：${response.status}`
        );
    }

    // 先頭にBOMがあれば取り除き、改行で分割して行の配列にする
    const lines = (await response.text())
        .replace(/^\uFEFF/, "")
        .split(/\r\n|\n|\r/);

    // 先頭の見出し行を確かめる
    if (lines[0] !== header) {
        throw new Error(`${label}の1行目は「${header}」にしてください。`);
    }

    const rows = [];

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
            throw new Error(`${label}の${lineNumber}行目：2列にしてください。`);
        }

        const first = data[0].trim();
        const second = data[1].trim();

        if (first === "" || second === "") {
            throw new Error(
                `${label}の${lineNumber}行目：${header.replace(",", "または")}が空欄です。`
            );
        }

        rows.push({ first, second, lineNumber });
    }

    return rows;
}

// CSVを読み込み、食材名をキーにしたMapを返す
// 値は料理名の Set（入れた順＝CSVの順を保ち、重複の確認を速くするため）
export async function loadRecipes() {
    const rows = await loadTwoColumnCsv(
        "ingredient_recipes.csv",
        "食材名,料理名",
        "CSV"
    );

    const recipes = new Map();

    for (const { first: ingredientName, second: recipeName } of rows) {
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

// 食材名の読み替え表（人参 → ニンジン など）を読み、Map<そろえた別名, 食材名> を返す
// 別名は normalizeName() でそろえてからキーにする（ひらがな・半角で打っても引けるように）
export async function loadAliases() {
    const rows = await loadTwoColumnCsv(
        "ingredient_aliases.csv",
        "別名,食材名",
        "読み替え表"
    );

    const aliases = new Map();

    for (const { first: alias, second: ingredientName } of rows) {
        aliases.set(normalizeName(alias), ingredientName);
    }

    return aliases;
}
