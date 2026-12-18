// 料理名に書かれている材料を拾い、data/ingredient_recipes.csv に足す
//
// 使い方（リポジトリ直下で）：
//   node tools/enrich-ingredients.js          … 足す組み合わせを数えるだけ（CSVは変えない）
//   node tools/enrich-ingredients.js --write  … CSVに書き込み、一覧を docs/data/ に書き出す
//
// 方針：誤って足すより、足さないほうがよい。料理名にはっきり書かれている材料だけを拾う。
// - 食材名（カタカナ）・そのひらがな・読み替え表の別名（人参・豚バラ など）で料理名を探す
// - 長い名前を先に当て、重なる短い名前は使わない（「牛乳プリン」の「牛」、「高野豆腐」の「豆腐」）
// - 2文字以下の名前は、まぎれにくいものだけ使う（「たい焼き」の「たい」、「かき揚げ」の「かき」を拾わない）
// - 塩・砂糖・酢などの基本の調味料は足さない（ほとんどの料理に当てはまり、検索の役に立たないため）
// 何度実行しても同じ結果になる（すでにある組み合わせは足さない）。

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const write = process.argv.includes("--write");

const RECIPES_PATH = new URL("data/ingredient_recipes.csv", root);
const ALIASES_PATH = new URL("data/ingredient_aliases.csv", root);
const REPORT_PATH = new URL("docs/data/料理名から足した材料.md", root);

// 足さない食材（基本の調味料）
const SKIP_TARGETS = new Set([
    "シオ", "サトウ", "ス", "コショウ", "サラダアブラ", "リョウリシュ"
]);

// 2文字以下でも使う名前（料理名でほかの意味になりにくいもの）
const SHORT_ALLOWED = new Set([
    // カタカナ
    "ツナ", "ナス", "ニラ", "ネギ", "カブ", "エビ", "イカ", "タコ", "サバ", "アジ",
    "タラ", "ブリ", "ゴマ", "ノリ", "ミソ", "カキ", "ユズ",
    "フキ", "セリ", "ハム",
    // ひらがな
    "なす", "にら", "ねぎ", "かぶ", "えび", "いか", "たこ", "さば", "あじ", "ぶり",
    "ごま", "のり", "みそ", "ゆず", "もち", "ふき", "せり",
    // 漢字1〜2文字の別名は、下の SHORT_KANJI_DENIED 以外を使う
]);

// 漢字の短い別名のうち、使わないもの（ほかの言葉の一部になりやすい）
// 「餅」は、わらび餅・大根餅のように切り餅を使わない料理が多い
const SHORT_KANJI_DENIED = new Set(["酒", "米", "栗", "桃", "柿", "餅"]);

// 当たっても使わない言葉（中に食材名を含むが、その食材ではないもの）
// 長い名前が先に当たるので、ここに書けば、重なる短い名前も使われない
const BLOCKERS = [
    "スイートポテト", "スイカ", "タコス", "タコライス", "アジア", "ブリトー", "ブリオッシュ",
    "モチモチ", "もちもち", "なすび", "ごまかし", "タラモ", "ノリノリ",
    "カキ氷", "かき氷", "セリーヌ",
    "ドライ",        // ドライカレーの「イカ」
    "スコーン",      // 「コーン」
    "メロンパン",    // メロンは入っていない
    "ブラウニー",    // 「ウニ」
    "かぶと",        // 鯛のかぶと煮（頭）
    "トマトもち",    // 「もち」がお餅か分からない
    "いももち",      // じゃがいもで作る「もち」
    "鶏がら", "鶏ガラ", // 骨でとるスープ。鶏肉そのものではない
    "バニラ",        // 「ニラ」
    "皮のラザニア"   // 餃子の皮で作るラザニア（ラザニアの麺は使わない）
];

// 料理名に出る言葉のうち、食材名・読み替え表にないが、材料がはっきり分かるもの
const EXTRA_KEYWORDS = [
    ["ピーナッツバター", "ピーナッツ"],
    ["むきエビ", "ムキエビ"],
    ["オムそば", "ヤキソバメン"],
    ["そばめし", "ヤキソバメン"],
    ["油そば", "チュウカメン"],
    ["まぜそば", "チュウカメン"],
    ["瓦そば", "チャソバ"]
];

// カタカナ → ひらがな
function toHiragana(text) {
    return text.replace(/[ァ-ヶ]/g, char =>
        String.fromCharCode(char.charCodeAt(0) - 0x60)
    );
}

function readCsv(url) {
    return readFileSync(url, "utf8")
        .replace(/^﻿/, "")
        .split(/\r?\n/)
        .slice(1)
        .filter(line => line.trim() !== "")
        .map(line => line.split(","));
}

// 料理名を探す言葉の一覧：[{ text, target }]（target が null なら「当たっても使わない」）
function buildKeywords(ingredientNames, aliasRows) {
    const keywords = new Map();

    const add = (text, target) => {
        if (text === "" || keywords.has(text)) {
            return;
        }
        keywords.set(text, target);
    };

    for (const text of BLOCKERS) {
        add(text, null);
    }

    for (const [text, target] of EXTRA_KEYWORDS) {
        add(text, target);
    }

    const isShortOk = text => text.length >= 3 || SHORT_ALLOWED.has(text);

    for (const name of ingredientNames) {
        if (SKIP_TARGETS.has(name)) {
            continue;
        }

        if (isShortOk(name)) {
            add(name, name);
        }

        const hiragana = toHiragana(name);

        if (isShortOk(hiragana)) {
            add(hiragana, name);
        }
    }

    for (const [alias, target] of aliasRows) {
        if (SKIP_TARGETS.has(target)) {
            continue;
        }

        const hasKanji = /[一-鿿]/.test(alias);
        const usable = hasKanji
            ? !SHORT_KANJI_DENIED.has(alias)
            : isShortOk(alias);

        if (!usable) {
            continue;
        }

        add(alias, target);

        // 「豚バラ」と「豚ばら」のように、かなの書き方が違うものも探す
        add(toHiragana(alias), target);
    }

    // 長い言葉から先に当てる
    return [...keywords]
        .map(([text, target]) => ({ text, target }))
        .sort((a, b) => b.text.length - a.text.length || a.text.localeCompare(b.text));
}

// 料理名から材料を拾う（重ならないよう、長い言葉を優先する）
function findIngredients(recipeName, keywords) {
    const taken = new Array(recipeName.length).fill(false);
    const found = [];

    for (const { text, target } of keywords) {
        let from = 0;
        let position;

        while ((position = recipeName.indexOf(text, from)) !== -1) {
            const end = position + text.length;
            from = position + 1;

            if (taken.slice(position, end).some(Boolean)) {
                continue;
            }

            taken.fill(true, position, end);

            if (target !== null && !found.some(item => item.target === target)) {
                found.push({ target, text });
            }
        }
    }

    return found;
}

const rows = readCsv(RECIPES_PATH);
const aliasRows = readCsv(ALIASES_PATH);

// 食材ごとの料理（CSVの順）と、料理ごとの食材
const byIngredient = new Map();
const byRecipe = new Map();

for (const [ingredient, recipe] of rows) {
    if (!byIngredient.has(ingredient)) {
        byIngredient.set(ingredient, []);
    }
    if (!byRecipe.has(recipe)) {
        byRecipe.set(recipe, new Set());
    }
    byIngredient.get(ingredient).push(recipe);
    byRecipe.get(recipe).add(ingredient);
}

const keywords = buildKeywords([...byIngredient.keys()], aliasRows);
const additions = [];

for (const [recipe, ingredients] of byRecipe) {
    for (const { target, text } of findIngredients(recipe, keywords)) {
        if (!ingredients.has(target)) {
            additions.push([target, recipe, text]);
        }
    }
}

const singleBefore = [...byRecipe.values()].filter(set => set.size === 1).length;
const added = new Map();

for (const [ingredient, recipe] of additions) {
    byRecipe.get(recipe).add(ingredient);
    if (!added.has(ingredient)) {
        added.set(ingredient, []);
    }
    added.get(ingredient).push(recipe);
}

const singleAfter = [...byRecipe.values()].filter(set => set.size === 1).length;

const summary = {
    pairsBefore: rows.length,
    added: additions.length,
    recipes: byRecipe.size,
    singleIngredientBefore: singleBefore,
    singleIngredientAfter: singleAfter,
    recipesTouched: new Set(additions.map(([, recipe]) => recipe)).size
};

console.log(JSON.stringify(summary, null, 2));

// --explain：足す組み合わせを「当たった言葉」つきで全部出す（見直し用）
if (process.argv.includes("--explain")) {
    for (const [ingredient, recipe, text] of additions) {
        console.log(`${text}\t${ingredient}\t${recipe}`);
    }
}

if (write) {
    // 食材ごとのまとまりの最後に足す（今の並び順は変えない）
    const lines = ["食材名,料理名"];

    for (const [ingredient, recipes] of byIngredient) {
        for (const recipe of [...recipes, ...(added.get(ingredient) ?? [])]) {
            lines.push(`${ingredient},${recipe}`);
        }
    }

    // 元のCSVと同じ改行（CRLF）で書き、差分を足した行だけにする
    writeFileSync(RECIPES_PATH, lines.join("\r\n") + "\r\n");

    // 何を足したかの一覧（人が見直せるように）
    const report = [
        "# 料理名から足した材料（自動生成）",
        "",
        "`node tools/enrich-ingredients.js --write` が書き出した一覧です。料理名にはっきり書かれている材料だけを足しています。",
        "",
        `- 足した組み合わせ：${summary.added}件（${summary.recipesTouched}品の料理）`,
        `- 材料が1つしかない料理：${summary.singleIngredientBefore}品 → ${summary.singleIngredientAfter}品`,
        "",
        "| 足した食材 | 件数 | 料理 |",
        "| --- | ---: | --- |",
        ...[...added]
            .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ja"))
            .map(([ingredient, recipes]) =>
                `| ${ingredient} | ${recipes.length} | ${recipes.join("、")} |`
            ),
        ""
    ];

    mkdirSync(new URL("docs/data/", root), { recursive: true });
    writeFileSync(REPORT_PATH, report.join("\n"));
    console.log("書き込みました。");
}

export { findIngredients, buildKeywords };
