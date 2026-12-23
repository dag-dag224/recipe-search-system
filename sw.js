// 電波がなくても使えるようにするための Service Worker
// 方針：まずネットから最新を取りにいき、取れなかったときだけ保存しておいた分を使う（ネット優先）
// こうすると、ネットにつながっていれば更新がすぐ反映され、古い画面が残り続けることがない

// 保存場所の名前。保存するファイルの一覧を変えたら、数字を上げる
const CACHE_NAME = "recipe-search-v3";

// 最初に保存しておくファイル（画面・部品・データ・アイコン）
// JSファイルやCSVを足したら、ここにも足す（テストで確かめている）
const APP_FILES = [
    "./",
    "./index.html",
    "./plan.html",
    "./shopping.html",
    "./cooked.html",
    "./manifest.webmanifest",
    "./css/style.css",
    "./js/main.js",
    "./js/recipeData.js",
    "./js/recipeSearch.js",
    "./js/recipeRules.js",
    "./js/recipeStorage.js",
    "./js/ingredientSuggestions.js",
    "./js/recipeEditor.js",
    "./js/preferences.js",
    "./js/ingredientCategory.js",
    "./js/ingredientMatching.js",
    "./js/recipeSuggestion.js",
    "./js/shoppingStorage.js",
    "./js/common.js",
    "./js/dataMerge.js",
    "./js/folderSync.js",
    "./js/folderPanel.js",
    "./js/plan.js",
    "./js/shopping.js",
    "./js/cooked.js",
    "./data/ingredient_recipes.csv",
    "./data/ingredient_aliases.csv",
    "./icons/icon-192.png",
    "./icons/icon-512.png",
    "./icons/icon-maskable-512.png",
    "./icons/apple-touch-icon.png",
    "./icons/favicon-64.png"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

// 古い版の保存場所を片付ける
self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(names => Promise.all(
                names
                    .filter(name => name.startsWith("recipe-search-") && name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener("fetch", event => {
    const request = event.request;
    const url = new URL(request.url);

    // このサイトのファイルの読み込みだけを扱う（Google検索へのリンクなどは触らない）
    if (request.method !== "GET" || url.origin !== self.location.origin) {
        return;
    }

    event.respondWith(networkFirst(request));
});

async function networkFirst(request) {
    const cache = await caches.open(CACHE_NAME);

    try {
        const response = await fetch(request);

        // 取れたものは、次に電波がないときのために保存し直す
        if (response.ok) {
            cache.put(request, response.clone());
        }

        return response;
    } catch (error) {
        // 「?」以降が違っても同じページとして探す（例：/?from=home）
        const cached = await cache.match(request, { ignoreSearch: true })
            ?? (request.mode === "navigate" ? await cache.match("./index.html") : undefined);

        if (cached) {
            return cached;
        }

        throw error;
    }
}
