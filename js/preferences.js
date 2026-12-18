// お気に入りと最近の検索を、このブラウザーに保存する
// どちらも無くても困らないデータなので、読めないときは空として扱い、画面を止めない

const FAVORITES_KEY = "recipeWeb.favorites.v1";
const RECENT_KEY = "recipeWeb.recentSearches.v1";

// 最近の検索を残す数
export const MAX_RECENT_SEARCHES = 5;

// 文字列の配列を読む。無い・壊れている・形が違うときは空の配列
function readStringList(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key) ?? "[]");

        return Array.isArray(value)
            ? value.filter(item => typeof item === "string" && item !== "")
            : [];
    } catch (error) {
        return [];
    }
}

// 文字列の配列を書く。書けなければ利用者向けの文で Error を投げる
function writeStringList(key, list, what) {
    try {
        localStorage.setItem(key, JSON.stringify(list));
    } catch (error) {
        throw new Error(
            `${what}を保存できませんでした。`
            + "保存容量やブラウザーの保存設定を確認してください。"
        );
    }
}

// お気に入りの料理名（入れた順）
export function loadFavorites() {
    return readStringList(FAVORITES_KEY);
}

// お気に入りに入れる・外す。入れたあとの状態（true＝お気に入り）を返す
export function toggleFavorite(recipeName) {
    const favorites = loadFavorites();
    const index = favorites.indexOf(recipeName);

    if (index === -1) {
        favorites.push(recipeName);
    } else {
        favorites.splice(index, 1);
    }

    writeStringList(FAVORITES_KEY, favorites, "お気に入り");

    return index === -1;
}

// 最近の検索（新しい順）。1件は「キャベツ,ニンジン」のような食材名のつながり
export function loadRecentSearches() {
    return readStringList(RECENT_KEY).slice(0, MAX_RECENT_SEARCHES);
}

// 検索した食材名の配列を、最近の検索の先頭に入れる（同じものは前から消す）
export function addRecentSearch(ingredientNames) {
    const query = ingredientNames.join(",");
    const recent = [
        query,
        ...loadRecentSearches().filter(item => item !== query)
    ].slice(0, MAX_RECENT_SEARCHES);

    writeStringList(RECENT_KEY, recent, "最近の検索");
}

export function clearRecentSearches() {
    try {
        localStorage.removeItem(RECENT_KEY);
    } catch (error) {
        // 消せなくても検索には困らない
    }
}
