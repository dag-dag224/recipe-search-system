import { loadAliases, loadRecipes } from "./recipeData.js";
import { RecipeSearch, splitIngredientNames } from "./recipeSearch.js";
import { isKatakanaName } from "./recipeRules.js";
import { clearAdditions, loadAdditions } from "./recipeStorage.js";
import { setupIngredientSuggestions } from "./ingredientSuggestions.js";
import { setupRecipeEditor } from "./recipeEditor.js";
import {
    addRecentSearch,
    clearRecentSearches,
    loadFavorites,
    loadRecentSearches,
    toggleFavorite
} from "./preferences.js";

// HTMLの部品を取得する
const searchScreen = document.getElementById("search-screen");
const addScreen = document.getElementById("add-screen");

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-ingredient");
const searchButton = document.getElementById("search-button");
const openAddButton = document.getElementById("open-add-button");

const resultMessage = document.getElementById("result-message");
const recipeList = document.getElementById("recipe-list");
const resultOptions = document.getElementById("result-options");
const onlyAllMatchCheckbox = document.getElementById("only-all-match");
const showMoreButton = document.getElementById("show-more-button");

const recentSection = document.getElementById("recent-searches");
const recentList = document.getElementById("recent-list");
const clearRecentButton = document.getElementById("clear-recent-button");

const favoritesDetails = document.getElementById("favorites");
const favoritesSummary = document.getElementById("favorites-summary");
const favoriteList = document.getElementById("favorite-list");

const recipeNameInput = document.getElementById("recipe-name");
const backButton = document.getElementById("back-button");
const resetAdditionsButton = document.getElementById("reset-additions-button");

const statusMessage = document.getElementById("status-message");
const errorMessage = document.getElementById("error-message");

// 検索と追加で共有するオブジェクト
let recipeSearch = null;

// 追加画面（setupRecipeEditor の戻り値。読み込み前は null）
let recipeEditor = null;

// 一度に検索できる食材の数と、一度に表示する料理の数
const MAX_SEARCH_INGREDIENTS = 10;
const RESULTS_PER_PAGE = 50;

// 今出している検索結果（「もっと見る」と絞り込みで使う。検索前は null）
// { ingredientNames, knownCount, results（全件）, notes, shownCount }
let currentSearch = null;

// 食材名の配列を「『A』『B』」の形の文にする
function quoteNames(names) {
    return names.map(name => `「${name}」`).join("");
}

// エラーメッセージを表示する
function showError(error) {
    errorMessage.textContent =
        error instanceof Error ? error.message : String(error);

    errorMessage.hidden = false;
}

// エラーメッセージを消す
function clearError() {
    errorMessage.textContent = "";
    errorMessage.hidden = true;
}

// 画面を切り替えるときなどに、前の案内とエラーを消す
function clearMessages() {
    clearError();
    statusMessage.textContent = "";
}

// 検索画面を表示する
function showSearchScreen() {
    addScreen.hidden = true;
    searchScreen.hidden = false;
    searchInput.focus();
}

// 追加画面を表示する
function showAddScreen() {
    recipeEditor.refresh();
    searchScreen.hidden = true;
    addScreen.hidden = false;
    recipeNameInput.focus();
}

// 検索欄の食材名を確かめ、登録されている食材名に直す
// 問題があれば { error: 案内文 }、なければ { ingredientNames, conversions } を返す
// conversions：直した名前の [打った名前, 直した名前]（「人参」→「ニンジン」など）
function checkSearchInput(text) {
    const typedNames = splitIngredientNames(text);

    if (typedNames.length === 0) {
        return { error: "食材を入力してください。" };
    }

    // ひらがな・半角カナ・別名（人参など）は食材名に直す
    const resolved = typedNames.map(name => ({
        typed: name,
        name: recipeSearch.resolveIngredientName(name)
    }));

    // カタカナに直せないものがあれば、検索せずに案内する
    const invalidNames = resolved
        .filter(({ name }) => !isKatakanaName(name))
        .map(({ typed }) => typed);

    if (invalidNames.length > 0) {
        return {
            error: `${quoteNames(invalidNames)}は、`
                + "カタカナかひらがなで入力してください。"
        };
    }

    // 直したあとで同じになったもの（人参,ニンジン）は1つにする
    const ingredientNames = [...new Set(resolved.map(({ name }) => name))];

    if (ingredientNames.length > MAX_SEARCH_INGREDIENTS) {
        return {
            error: `食材は${MAX_SEARCH_INGREDIENTS}個までにしてください。`
                + `（今は${ingredientNames.length}個です）`
        };
    }

    // カタカナで打った分は知らせなくてよいので、文字が変わったものだけ
    const conversions = resolved
        .filter(({ typed, name }) => typed !== name)
        .map(({ typed, name }) => [typed, name]);

    return { ingredientNames, conversions };
}

// 「全部使う料理だけ」に絞るか（登録されている食材が2つ以上のときだけ選べる）
function isOnlyAllMatch() {
    return onlyAllMatchCheckbox.checked && currentSearch.knownCount >= 2;
}

// 今の絞り込みで出す料理（全件）
function visibleResults() {
    const { results, knownCount } = currentSearch;

    return isOnlyAllMatch()
        ? results.filter(result => result.matchedIngredients.length === knownCount)
        : results;
}

// 検索結果の上に出す案内文を作る
function buildResultMessage(total, shownCount) {
    const { ingredientNames, notes } = currentSearch;
    const inputLabel = `「${ingredientNames.join("・")}」`;
    const verb = isOnlyAllMatch() ? "を全部使う料理" : "を使う料理";

    let message;

    if (total === 0) {
        message = isOnlyAllMatch() && currentSearch.results.length > 0
            ? `${inputLabel}${verb}はありません。`
                + "チェックを外すと、一部を使う料理が出ます。"
            : `${inputLabel}に該当する料理はありません。`;
    } else {
        message = total > shownCount
            ? `${inputLabel}${verb}：全${total}件のうち、`
                + `関連性の高い${shownCount}件を表示`
            : `${inputLabel}${verb}：${total}件`;
    }

    return [message, ...notes].join("\n");
}

// 料理名から、Googleでレシピを探すリンクを作る（新しいタブで開く）
function createRecipeLink(recipeName) {
    const link = document.createElement("a");

    link.href = "https://www.google.com/search?q="
        + encodeURIComponent(recipeName + " レシピ");
    link.textContent = recipeName;
    link.target = "_blank";
    link.rel = "noopener noreferrer";

    return link;
}

// お気に入りに入れる・外すボタン（☆／★）を作る
function createFavoriteButton(recipeName, favorites) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "favorite-button";
    button.dataset.recipeName = recipeName;
    button.setAttribute("aria-label", `「${recipeName}」をお気に入りに入れる`);
    setFavoriteButtonState(button, favorites.includes(recipeName));

    button.addEventListener("click", () => {
        let isFavorite;

        try {
            isFavorite = toggleFavorite(recipeName);
        } catch (error) {
            showError(error);
            return;
        }

        // お気に入り一覧のボタンは一覧ごと作り直して消えるので、先に覚えておく
        const wasInFavoriteList = favoriteList.contains(button);

        // 同じ料理のボタン（結果とお気に入り一覧）をそろえる
        updateFavoriteButtons(recipeName, isFavorite);
        renderFavorites();

        if (wasInFavoriteList) {
            (favoritesDetails.hidden ? searchInput : favoritesSummary).focus();
        }

        statusMessage.textContent = isFavorite
            ? `「${recipeName}」をお気に入りに入れました。`
            : `「${recipeName}」をお気に入りから外しました。`;
    });

    return button;
}

// ボタンの見た目と、押されているかどうか（読み上げ用）をそろえる
function setFavoriteButtonState(button, isFavorite) {
    button.textContent = isFavorite ? "★" : "☆";
    button.setAttribute("aria-pressed", isFavorite ? "true" : "false");
}

function updateFavoriteButtons(recipeName, isFavorite) {
    for (const button of recipeList.querySelectorAll(".favorite-button")) {
        if (button.dataset.recipeName === recipeName) {
            setFavoriteButtonState(button, isFavorite);
        }
    }
}

// 料理1件分の li 要素を作る
// inputCount：入力した食材の数（2つ以上のときだけ「使う食材」を添える）
function createRecipeItem(result, inputCount, favorites) {
    const item = document.createElement("li");
    const text = document.createElement("div");
    text.className = "recipe-text";

    text.appendChild(createRecipeLink(result.recipeName));

    if (inputCount > 1) {
        const matched = document.createElement("p");
        matched.className = "matched-ingredients";
        matched.textContent =
            `使う食材：${result.matchedIngredients.join("・")}`
            + `（${result.matchedIngredients.length}/${inputCount}）`;
        text.appendChild(matched);
    }

    item.append(text, createFavoriteButton(result.recipeName, favorites));

    return item;
}

// お気に入りの一覧を作り直す（1件もなければ出さない）
function renderFavorites() {
    const favorites = loadFavorites();

    favoritesDetails.hidden = favorites.length === 0;
    favoritesSummary.textContent = `お気に入り（${favorites.length}品）`;

    favoriteList.replaceChildren(...favorites.map(recipeName => {
        const item = document.createElement("li");
        const text = document.createElement("div");
        text.className = "recipe-text";
        text.appendChild(createRecipeLink(recipeName));
        item.append(text, createFavoriteButton(recipeName, favorites));
        return item;
    }));
}

// 最近の検索を作り直す（1件もなければ出さない）
function renderRecentSearches() {
    const recent = loadRecentSearches();

    recentSection.hidden = recent.length === 0;

    recentList.replaceChildren(...recent.map(query => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        const label = query.split(",").join("・");

        button.type = "button";
        button.textContent = label;
        button.setAttribute("aria-label", `「${label}」でもう一度検索する`);
        button.addEventListener("click", () => {
            searchInput.value = query;
            clearError();
            displaySearchResults();
        });

        item.appendChild(button);
        return item;
    }));
}

clearRecentButton.addEventListener("click", () => {
    clearRecentSearches();
    renderRecentSearches();
    statusMessage.textContent = "最近の検索を消しました。";
    searchInput.focus();
});

// 案内文と「もっと見る」ボタンを、今の表示件数に合わせる
function updateResultFooter(results) {
    const { shownCount } = currentSearch;

    resultMessage.textContent = buildResultMessage(results.length, shownCount);

    const remaining = results.length - shownCount;
    showMoreButton.hidden = remaining <= 0;
    showMoreButton.textContent =
        `次の${Math.min(RESULTS_PER_PAGE, remaining)}件を見る（残り${remaining}件）`;
}

// 検索結果を最初のページから出し直す（検索したとき・絞り込みを変えたとき）
function renderResults() {
    const results = visibleResults();
    const inputCount = currentSearch.ingredientNames.length;
    const favorites = loadFavorites();

    currentSearch.shownCount = Math.min(RESULTS_PER_PAGE, results.length);

    // 部品をまとめて作り、画面へは1回で入れる
    recipeList.replaceChildren(
        ...results
            .slice(0, currentSearch.shownCount)
            .map(result => createRecipeItem(result, inputCount, favorites))
    );

    updateResultFooter(results);
}

// 続きの料理を足す
function showMoreResults() {
    const results = visibleResults();
    const inputCount = currentSearch.ingredientNames.length;
    const from = currentSearch.shownCount;
    const favorites = loadFavorites();

    currentSearch.shownCount = Math.min(from + RESULTS_PER_PAGE, results.length);

    const items = results
        .slice(from, currentSearch.shownCount)
        .map(result => createRecipeItem(result, inputCount, favorites));

    recipeList.append(...items);
    updateResultFooter(results);

    // 押したボタンが下へ動くので、足した最初の料理へ移る
    items[0]?.querySelector("a").focus();
}

// 検索結果を表示する
function displaySearchResults() {
    if (recipeSearch === null) {
        return;
    }

    // 前回の検索結果を消す
    currentSearch = null;
    recipeList.replaceChildren();
    resultOptions.hidden = true;
    showMoreButton.hidden = true;

    const { error, ingredientNames, conversions } =
        checkSearchInput(searchInput.value);

    if (error) {
        resultMessage.textContent = error;
        return;
    }

    const { results } = recipeSearch.searchByIngredients(
        ingredientNames,
        Infinity
    );

    // 最近の検索に残す（保存できなくても検索には困らないので、失敗は無視する）
    try {
        addRecentSearch(ingredientNames);
    } catch (error) {
        // 何もしない
    }
    renderRecentSearches();

    // 登録されていない食材は、検索に使わなかったことを知らせる
    const unknownNames = ingredientNames.filter(
        name => !recipeSearch.hasIngredient(name)
    );

    const notes = [];

    if (conversions.length > 0) {
        notes.push(
            conversions
                .map(([typed, name]) => `「${typed}」を「${name}」`)
                .join("、")
            + "として探しました。"
        );
    }

    if (unknownNames.length > 0) {
        notes.push(
            `${quoteNames(unknownNames)}は登録されていない食材のため、`
            + "検索に使いませんでした。"
        );
    }

    currentSearch = {
        ingredientNames,
        knownCount: ingredientNames.length - unknownNames.length,
        results,
        notes,
        shownCount: 0
    };

    // 登録されている食材が2つ以上のときだけ、絞り込みを出す
    resultOptions.hidden = currentSearch.knownCount < 2 || results.length === 0;

    renderResults();
}

// 絞り込みを変えたら、検索し直さずに出し直す
onlyAllMatchCheckbox.addEventListener("change", () => {
    if (currentSearch !== null) {
        renderResults();
    }
});

showMoreButton.addEventListener("click", showMoreResults);

// 検索ボタン・Enterキーで検索する
searchForm.addEventListener("submit", event => {
    event.preventDefault();
    clearError();
    displaySearchResults();
});

// レシピ追加画面へ移動する
openAddButton.addEventListener("click", () => {
    if (recipeSearch === null) {
        return;
    }

    clearMessages();
    showAddScreen();
});

// 検索画面へ戻る
backButton.addEventListener("click", () => {
    clearMessages();
    recipeEditor.reset();
    showSearchScreen();
});

// 検索欄に食材が入っていれば、結果を今の表で出し直す
function refreshSearchResults() {
    if (searchInput.value.trim() !== "") {
        displaySearchResults();
    }
}

// 追加画面をつなぐ（追加データが読めたときだけ呼ぶ）
function enableRecipeEditor() {
    recipeEditor = setupRecipeEditor({
        recipeSearch: recipeSearch,
        messages: {
            showStatus: text => {
                statusMessage.textContent = text;
            },
            showError: showError,
            clear: clearMessages
        },
        onAdded: () => {
            showSearchScreen();
            refreshSearchResults();
        },
        onChanged: refreshSearchResults
    });

    openAddButton.disabled = false;
}

// 壊れた保存データを消して、追加できる状態に戻す
resetAdditionsButton.addEventListener("click", () => {
    const ok = window.confirm(
        "このブラウザーで追加したレシピのデータを消します。\n"
        + "読めなくなったデータは元に戻せません。よろしいですか？"
    );

    if (!ok) {
        return;
    }

    try {
        clearAdditions();
    } catch (error) {
        showError(error);
        return;
    }

    recipeSearch.setAdditions([]);
    resetAdditionsButton.hidden = true;
    clearError();
    enableRecipeEditor();
    refreshSearchResults();

    statusMessage.textContent =
        "追加したレシピのデータを消しました。レシピの追加ができます。";
    searchInput.focus();
});

// 起動時の読み込み処理
async function initialize() {
    clearError();
    statusMessage.textContent = "レシピデータを読み込んでいます。";

    searchInput.disabled = true;
    searchButton.disabled = true;
    openAddButton.disabled = true;

    let recipes;
    let aliases;
    let aliasesFailed = false;

    try {
        // CSVの基本データと読み替え表を、同時に読み込む
        // 読み替え表が読めなくても、カタカナでの検索はできるので続ける
        [recipes, aliases] = await Promise.all([
            loadRecipes(),
            loadAliases().catch(() => {
                aliasesFailed = true;
                return new Map();
            })
        ]);
    } catch (error) {
        recipeSearch = null;
        statusMessage.textContent = "データを読み込めませんでした。";
        showError(error);
        return;
    }

    recipeSearch = new RecipeSearch(recipes, aliases);

    const loadedMessage = `読み込み完了：食材${recipes.size}種類`
        + (aliasesFailed ? "（漢字などでの検索は使えません）" : "");

    // 検索欄と追加画面の材料名に入力候補をつなぐ（追加したレシピの材料も、Mapを通して候補に出る）
    setupIngredientSuggestions({
        input: searchInput,
        listbox: document.getElementById("search-suggestions"),
        liveRegion: document.getElementById("suggestions-status"),
        recipeSearch: recipeSearch
    });

    setupIngredientSuggestions({
        input: document.getElementById("ingredient-names"),
        listbox: document.getElementById("ingredient-suggestions"),
        liveRegion: document.getElementById("ingredient-suggestions-status"),
        recipeSearch: recipeSearch
    });

    renderRecentSearches();
    renderFavorites();

    searchInput.disabled = false;
    searchButton.disabled = false;

    try {
        // ブラウザーに保存した追加データを読み込み、検索用Mapへ復元する
        const savedEntries = loadAdditions();
        recipeSearch.applyAdditions(savedEntries);
    } catch (error) {
        // 追加データが読めなくても、CSVのデータで検索は続けられるようにする
        // 壊れた保存データを上書きしないよう、追加ボタンは使えないままにする
        statusMessage.textContent =
            loadedMessage + "\n追加したレシピは読み込めませんでした。";
        showError(
            error instanceof Error
                ? error.message
                    + "\n元のデータでの検索はできますが、"
                    + "レシピの追加はできません。"
                : String(error)
        );
        resetAdditionsButton.hidden = false;
        return;
    }

    enableRecipeEditor();

    statusMessage.textContent = loadedMessage;
}

initialize();

// 電波がなくても使えるよう、Service Worker を登録する
// 使えないブラウザーや file:// で開いたときは何もしない（今までどおり動く）
if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {
            // 登録できなくても、ネットにつながっていれば使える
        });
    });
}
