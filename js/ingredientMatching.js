// 普段の書き方の食材名を、レシピデータ（CSV）の食材名と比べられるようにする

import {
    findLongestMatch,
    getCategory,
    toIngredientKey
} from "./ingredientCategory.js";

// 大まかな名前と、それに含まれる食材
// 「豚バラ」は「豚肉」のレシピにも使える、という関係を表す
const FAMILIES = {
    ブタニク: [
        "ブタバラニク", "ブタコマギレニク", "ブタロースニク",
        "ブタカタロースニク", "ブタモモニク", "ブタヒレニク"
    ],
    トリニク: ["トリムネニク", "トリモモニク", "トリササミ"],
    ギュウニク: [
        "ギュウバラニク", "ギュウコマギレニク", "ギュウモモニク",
        "ギュウカタロースニク"
    ],
    ヒキニク: [
        "アイビキニク", "ブタヒキニク", "トリヒキニク", "ギュウヒキニク"
    ],
    トウフ: ["モメンドウフ", "キヌゴシドウフ"],
    ネギ: ["ナガネギ", "コネギ"],
    エビ: ["ムキエビ"],
    サケ: ["シオザケ"],
    ワカメ: ["カンソウワカメ"],
    ノリ: ["ヤキノリ"],
    トマト: ["ミニトマト"],
    レタス: ["サニーレタス", "リーフレタス"],
    ウドン: ["レイトウウドン"],
    ソーセージ: ["ウインナー"],
    パン: ["ショクパン"],
    チーズ: ["ピザヨウチーズ", "スライスチーズ"]
};

const relatedNames = new Map();

function relate(from, to) {
    const key = toIngredientKey(from);

    if (!relatedNames.has(key)) {
        relatedNames.set(key, []);
    }

    relatedNames.get(key).push(toIngredientKey(to));
}

for (const [general, specifics] of Object.entries(FAMILIES)) {
    for (const specific of specifics) {
        relate(general, specific);
        relate(specific, general);
    }
}

// 食材名を、比較に使う名前の集まりに変える
// 例：「豚バラ」→ ブタバラニク・ブタニク
// ingredientNames：CSVの食材名
// aliases：読み替え表（recipeData.js の loadAliases()）
export function createIngredientResolver(ingredientNames, aliases) {
    const knownNames = new Map();

    for (const [alias, name] of aliases) {
        knownNames.set(toIngredientKey(alias), toIngredientKey(name));
    }

    for (const name of ingredientNames) {
        knownNames.set(toIngredientKey(name), toIngredientKey(name));
    }

    return ingredientName => {
        const key = toIngredientKey(ingredientName);
        let name = knownNames.get(key);

        if (!name) {
            const match = findLongestMatch(key, knownNames);

            // 「トマトソース」を「トマト」とみなさないよう、分類も比べる
            if (
                match !== null
                && getCategory(match) === getCategory(ingredientName)
            ) {
                name = match;
            }
        }

        if (!name) {
            return new Set([key]);
        }

        return new Set([name, ...(relatedNames.get(name) ?? [])]);
    };
}
