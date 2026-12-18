import {
    hasForbiddenChars,
    isKatakanaName,
    normalizeName,
    toKatakana
} from "./recipeRules.js";

// 検索欄で食材を区切る文字（半角・全角カンマ、読点、スペース）
// 検索と入力候補で同じ区切りを使い、ずれないようにする
const SEPARATOR_PATTERN = /[,，、\s]+/;

// 検索欄の入力を食材名の配列にする
// 空の要素と重複を除き、入力した順を保つ
export function splitIngredientNames(text) {
    const names = text
        .split(SEPARATOR_PATTERN)
        .filter(name => name !== "");

    return [...new Set(names)];
}

// 検索欄の入力を「最後の食材より前」と「今打っている最後の食材」に分ける
// 例："キャベツ,にん" → { before: "キャベツ,", last: "にん" }
export function splitLastIngredient(text) {
    const match = text.match(/^([\s\S]*[,，、\s])?([^,，、\s]*)$/);

    return {
        before: match[1] ?? "",
        last: match[2]
    };
}

// ひらがな → カタカナは recipeRules.js にある（入力候補からも使うので、ここからも出す）
export { toKatakana };

// 検索結果の並び順を決める
// 1. 入力した食材を多く使う料理ほど前
// 2. 同じ数なら、先に入力した食材を使う料理を前（使う食材の番号を前から比べる）
// 3. それでも同じなら、見つけた順（＝CSVの順。追加したレシピは後ろ）
function compareCandidates(a, b) {
    if (a.matchedIndexes.length !== b.matchedIndexes.length) {
        return b.matchedIndexes.length - a.matchedIndexes.length;
    }

    for (let i = 0; i < a.matchedIndexes.length; i++) {
        if (a.matchedIndexes[i] !== b.matchedIndexes[i]) {
            return a.matchedIndexes[i] - b.matchedIndexes[i];
        }
    }

    return a.foundOrder - b.foundOrder;
}

export class RecipeSearch {

    // aliases：Map<そろえた別名, 食材名>（人参 → ニンジン など。recipeData.js の loadAliases()）
    constructor(recipes, aliases = new Map()) {
        // CSVから作った元の表（追加分を消したときに戻せるよう、別に持っておく）
        this.baseRecipes = cloneRecipes(recipes);

        // 検索に使う表：Map<食材名, Set<料理名>>（元の表＋このブラウザーで追加した分）
        this.recipes = recipes;

        this.aliases = aliases;
    }

    // 打った名前を、登録されている食材名に直す
    // 半角カナ・ひらがなはカタカナに、「人参」のような別名は食材名にする
    // 直せなければ、そろえただけの文字を返す（全角カタカナでなければ検索には使えない）
    resolveIngredientName(text) {
        const name = normalizeName(text);

        if (this.recipes.has(name)) {
            return name;
        }

        return this.aliases.get(name) ?? name;
    }

    // 食材名が登録されているか（CSVか追加データに1件以上あるか）
    hasIngredient(ingredientName) {
        return this.recipes.has(ingredientName);
    }

    // 複数の食材名から料理を探し、関連性の高い順に並べて返す
    // ingredientNames は入力した順の食材名の配列（重複なし・確認済み）を想定する
    // 戻り値：{ total: 候補の総数, results: [{ recipeName, matchedIngredients }] }
    searchByIngredients(ingredientNames, limit) {
        // 料理名 → { 使う食材の番号（入力順）, 見つけた順 }
        const candidates = new Map();
        let foundOrder = 0;

        ingredientNames.forEach((ingredientName, ingredientIndex) => {
            const recipeNames = this.recipes.get(ingredientName);

            if (!recipeNames) {
                return;
            }

            for (const recipeName of recipeNames) {
                if (!candidates.has(recipeName)) {
                    candidates.set(recipeName, {
                        recipeName: recipeName,
                        matchedIndexes: [],
                        foundOrder: foundOrder
                    });
                    foundOrder++;
                }

                candidates.get(recipeName).matchedIndexes.push(ingredientIndex);
            }
        });

        const sorted = [...candidates.values()].sort(compareCandidates);

        const results = sorted.slice(0, limit).map(candidate => ({
            recipeName: candidate.recipeName,
            matchedIngredients: candidate.matchedIndexes.map(
                index => ingredientNames[index]
            )
        }));

        return {
            total: candidates.size,
            results: results
        };
    }

    // 打っている途中の文字から、登録済みの食材名の候補を返す
    // ひらがなはカタカナに直して探す。exclude に入れた食材名は候補から外す
    // 並び順：前から一致 → 途中に含む。同じなら料理の多い順 → 50音順
    // 戻り値：[{ ingredientName, recipeCount }]
    suggestIngredients(text, exclude = [], limit = 6) {
        const keyword = normalizeName(text);

        if (keyword === "") {
            return [];
        }

        const excludeSet = new Set(exclude);

        // 食材名 → 一番よい一致（前から一致を優先）
        const found = new Map();

        const consider = (ingredientName, matchedText) => {
            if (excludeSet.has(ingredientName)) {
                return;
            }

            const recipeNames = this.recipes.get(ingredientName);
            const position = matchedText.indexOf(keyword);

            if (recipeNames === undefined || position === -1) {
                return;
            }

            const isPrefix = position === 0;

            if (found.get(ingredientName)?.isPrefix) {
                return;
            }

            found.set(ingredientName, {
                ingredientName: ingredientName,
                recipeCount: recipeNames.size,
                isPrefix: isPrefix
            });
        };

        for (const ingredientName of this.recipes.keys()) {
            consider(ingredientName, ingredientName);
        }

        // 別名でも探す（「人」→ 人参 → ニンジン、「牛」→ 牛肉 → ギュウニク など）
        for (const [alias, ingredientName] of this.aliases) {
            consider(ingredientName, alias);
        }

        const candidates = [...found.values()];

        candidates.sort((a, b) => {
            if (a.isPrefix !== b.isPrefix) {
                return a.isPrefix ? -1 : 1;
            }

            if (a.recipeCount !== b.recipeCount) {
                return b.recipeCount - a.recipeCount;
            }

            return a.ingredientName.localeCompare(b.ingredientName, "ja");
        });

        return candidates.slice(0, limit).map(candidate => ({
            ingredientName: candidate.ingredientName,
            recipeCount: candidate.recipeCount
        }));
    }

    // 料理名と材料名の入力を確かめ、{ name, ingredients }（材料は重複なし）を返す
    // 誤りがあれば、利用者向けの文で Error を投げる。表は変えない
    parseRecipeInput(recipeName, ingredientNames) {
        const name = recipeName.trim();
        const ingredientsInput = ingredientNames.trim();

        if (name === "" || ingredientsInput === "") {
            throw new Error("料理名と材料名を入力してください。");
        }

        if (hasForbiddenChars(name)) {
            throw new Error(
                "料理名には半角カンマや改行を入れないでください。"
            );
        }

        if (/[\r\n]/.test(ingredientsInput)) {
            throw new Error(
                "材料は改行せず、半角カンマで区切ってください。"
            );
        }

        // 半角カンマで分割し、前後の空白と空の要素を除く
        const ingredients = ingredientsInput
            .split(",")
            .map(ingredient => ingredient.trim())
            .filter(ingredient => ingredient !== "");

        if (ingredients.length === 0) {
            throw new Error("材料名を1つ以上入力してください。");
        }

        // ひらがな・半角カナ・別名（人参など）は食材名に直す
        // 検索できる形（全角カタカナ）に直せないものは受け付けない
        const resolved = ingredients.map(ingredient => {
            if (/[、，]/.test(ingredient)) {
                throw new Error(
                    "材料は「、」ではなく半角カンマ「,」で区切ってください。"
                );
            }

            const resolvedName = this.resolveIngredientName(ingredient);

            if (!isKatakanaName(resolvedName)) {
                throw new Error(
                    `材料名「${ingredient}」は、カタカナかひらがなで入力してください。`
                );
            }

            return resolvedName;
        });

        // Setを使い、入力内で重複した材料名を取り除く
        return { name, ingredients: [...new Set(resolved)] };
    }

    // 入力を確認し、新しく追加するデータを作る
    // すでに登録されている組み合わせ（CSV・追加済み）は含めない。表は変えない
    prepareAddition(recipeName, ingredientNames) {
        const { name, ingredients } =
            this.parseRecipeInput(recipeName, ingredientNames);

        return ingredients
            .filter(ingredientName =>
                !this.recipes.get(ingredientName)?.has(name)
            )
            .map(ingredientName => ({
                ingredientName: ingredientName,
                recipeName: name
            }));
    }

    // 元のCSVにある組み合わせか
    isBaseEntry(entry) {
        return this.baseRecipes.get(entry.ingredientName)?.has(entry.recipeName)
            ?? false;
    }

    // 保存データ（読み込んだファイルなど）の1件が、検索に使える形か
    isUsableEntry(entry) {
        return entry !== null
            && typeof entry === "object"
            && typeof entry.ingredientName === "string"
            && typeof entry.recipeName === "string"
            && isKatakanaName(entry.ingredientName)
            && entry.recipeName.trim() === entry.recipeName
            && entry.recipeName !== ""
            && !hasForbiddenChars(entry.recipeName);
    }

    // データを検索用Mapに足す
    applyAdditions(entries) {
        for (const entry of entries) {
            let recipeNames = this.recipes.get(entry.ingredientName);

            if (recipeNames === undefined) {
                recipeNames = new Set();
                this.recipes.set(entry.ingredientName, recipeNames);
            }

            // 同じ料理名は Set が1つにまとめる（入れた順は保つ）
            recipeNames.add(entry.recipeName);
        }
    }

    // 検索用Mapを「元の表＋entries」で作り直す（追加分を消したり直したりしたとき）
    // 同じ Map のまま中身を入れかえるので、ほかの部品が持っている参照も使える
    setAdditions(entries) {
        this.recipes.clear();

        for (const [ingredientName, recipeNames] of this.baseRecipes) {
            this.recipes.set(ingredientName, new Set(recipeNames));
        }

        this.applyAdditions(entries);
    }
}

// 表をまるごと写す（Set も新しく作る）
function cloneRecipes(recipes) {
    const copy = new Map();

    for (const [ingredientName, recipeNames] of recipes) {
        copy.set(ingredientName, new Set(recipeNames));
    }

    return copy;
}
