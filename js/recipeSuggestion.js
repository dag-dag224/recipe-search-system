// 家にある食材を使える料理を選ぶ

import { getCategory, toIngredientKey } from "./ingredientCategory.js";
import { createIngredientResolver } from "./ingredientMatching.js";

const SEASONING_CATEGORY = "調味料";

// この日数以内に作った料理は後ろに回す
export const RECENT_DAYS = 14;

// 料理名をキーにした食材の一覧を作る
// 自分で書いた料理は食材がそろっているので、CSVより優先する
function collectRecipes(csvRecipes, ownRecipes) {
    const recipes = new Map();

    for (const [ingredientName, recipeNames] of csvRecipes) {
        for (const recipeName of recipeNames) {
            if (!recipes.has(recipeName)) {
                recipes.set(recipeName, []);
            }

            recipes.get(recipeName).push(ingredientName);
        }
    }

    for (const { name, ingredients } of ownRecipes) {
        if (ingredients.length > 0) {
            recipes.set(name, ingredients);
        }
    }

    return recipes;
}

function intersects(first, second) {
    for (const value of first) {
        if (second.has(value)) {
            return true;
        }
    }

    return false;
}

// csvRecipes：食材名をキーにした料理名の一覧
// aliases：食材名の読み替え表
// ownRecipes：献立と作った記録の { name, ingredients }（後の要素ほど優先）
// stockItems：家にある食材
// lastCookedDates：料理名をキーにした、最後に作った日
// recentLimit：この日以降に作った料理を「最近作った」とみなす
export function suggestRecipes({
    csvRecipes,
    aliases,
    ownRecipes,
    stockItems,
    customCategories,
    plannedNames,
    lastCookedDates,
    recentLimit
}) {
    const resolve = createIngredientResolver(csvRecipes.keys(), aliases);
    const stock = new Map();

    // 買った日が古い順に、同じ食材を1つにまとめる
    const sortedItems = [...stockItems].sort((a, b) =>
        Date.parse(a.boughtAt) - Date.parse(b.boughtAt)
    );

    for (const item of sortedItems) {
        const key = toIngredientKey(item.name);

        if (!stock.has(key)) {
            stock.set(key, {
                name: item.name,
                order: stock.size,
                names: resolve(item.name),
                // 調味料はほとんどの料理に使うので、選ぶ理由にしない
                isSeasoning:
                    getCategory(item.name, customCategories)
                    === SEASONING_CATEGORY
            });
        }
    }

    const stockList = [...stock.values()];
    const suggestions = [];

    for (const [name, ingredients] of collectRecipes(csvRecipes, ownRecipes)) {
        if (plannedNames.has(name)) {
            continue;
        }

        const matched = new Set();
        const missing = [];
        const missingSeasonings = [];

        for (const ingredient of ingredients) {
            const names = resolve(ingredient);
            const found = stockList.filter(item =>
                intersects(item.names, names)
            );

            if (found.length === 0) {
                const category = getCategory(ingredient, customCategories);

                if (category === SEASONING_CATEGORY) {
                    missingSeasonings.push(ingredient);
                } else {
                    missing.push(ingredient);
                }
            }

            for (const item of found) {
                matched.add(item);
            }
        }

        const mainItems = [...matched].filter(item => !item.isSeasoning);

        if (mainItems.length === 0) {
            continue;
        }

        const lastCookedOn = lastCookedDates.get(name) ?? null;

        suggestions.push({
            name,
            stockNames: [...matched]
                .sort((a, b) => a.order - b.order)
                .map(item => item.name),
            missing,
            missingSeasonings,
            lastCookedOn,
            isRecent: lastCookedOn !== null && lastCookedOn >= recentLimit,
            matchedCount: mainItems.length,
            oldestOrder: Math.min(...mainItems.map(item => item.order))
        });
    }

    // 最近作っていない → 使える食材が多い → 買い足しが少ない
    // → 古い食材を使える、の順に並べる
    return suggestions.sort((a, b) =>
        Number(a.isRecent) - Number(b.isRecent)
        || b.matchedCount - a.matchedCount
        || a.missing.length - b.missing.length
        || a.oldestOrder - b.oldestOrder
    );
}
