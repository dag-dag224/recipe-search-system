// 電波がなくても使えるようにするための Service Worker
// 方針：まずネットから最新を取りにいき、取れなかったときだけ保存しておいた分を使う（ネット優先）
// こうすると、ネットにつながっていれば更新がすぐ反映され、古い画面が残り続けることがない
// 電波が弱くて返事が遅いときは、保存しておいた分に切り替える

// 保存場所の名前。保存するファイルの一覧を変えたら、数字を上げる
const CACHE_NAME = "recipe-search-v4";

// 返事をこの時間だけ待ち、来なければ保存しておいた分を使う
const NETWORK_WAIT_MS = 3000;

// 一度遅かったら、しばらくは待たずに保存しておいた分を使う
// （部品ごとに待つと、画面が出るまでの時間が足し合わさるため）
const SLOW_PERIOD_MS = 30000;
let slowUntil = 0;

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
    "./js/serviceWorker.js",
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
            // ブラウザーの一時保存は使わず、同じ版のファイルをそろえる
            .then(cache => cache.addAll(
                APP_FILES.map(path => new Request(path, { cache: "reload" }))
            ))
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

    const network = fetchAndSave(request);

    // 保存しておいた分を先に返しても、最新の取得は続けて次に備える
    event.waitUntil(network.catch(() => {}));
    event.respondWith(networkFirst(request, network));
});

// 最新を取り、次に電波がないときのために保存し直す
async function fetchAndSave(request) {
    // 更新の直後に新旧のファイルが混ざらないよう、変わっていないかを毎回確かめる
    const response = await fetch(request, { cache: "no-cache" });

    if (response.ok) {
        const copy = response.clone();

        // 保存できなくても、取れたものは画面に出す
        caches.open(CACHE_NAME)
            .then(cache => cache.put(request, copy))
            .catch(() => {});
    }

    return response;
}

async function findCached(request) {
    const cache = await caches.open(CACHE_NAME);

    // 「?」以降が違っても同じページとして探す（例：/?from=home）
    return await cache.match(request, { ignoreSearch: true })
        ?? (request.mode === "navigate" ? await cache.match("./index.html") : undefined);
}

async function networkFirst(request, network) {
    const waitMs = Date.now() < slowUntil ? 0 : NETWORK_WAIT_MS;
    let timer;
    const timeout = new Promise(resolve => {
        timer = setTimeout(() => resolve(null), waitMs);
    });

    try {
        const response = await Promise.race([network, timeout]);

        if (response !== null) {
            return response;
        }

        const cached = await findCached(request);

        if (cached) {
            slowUntil = Date.now() + SLOW_PERIOD_MS;
            return cached;
        }

        // 保存しておいた分がなければ、返事を待つしかない
        return await network;
    } catch (error) {
        const cached = await findCached(request);

        if (cached) {
            return cached;
        }

        throw error;
    } finally {
        clearTimeout(timer);
    }
}
