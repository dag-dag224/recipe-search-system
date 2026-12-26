import {
    MEAL_TIMES,
    PLAN_STATUS,
    changePlanDate,
    STATUS,
    deletePlan,
    loadCategories,
    loadItems,
    loadMeals,
    loadPlans,
    savePlan,
    setIngredientNeeded
} from "./shoppingStorage.js";
import {
    createButton,
    createDateEditor,
    formatShortDate,
    perform,
    requestPersistence,
    toDate,
    toDateText
} from "./common.js";
import { startFolderSync } from "./folderPanel.js";
import { registerServiceWorker } from "./serviceWorker.js";
import { toIngredientKey } from "./ingredientCategory.js";
import { loadAliases, loadRecipes } from "./recipeData.js";
import { RecipeSearch } from "./recipeSearch.js";
import { loadAdditions } from "./recipeStorage.js";
import { RECENT_DAYS, suggestRecipes } from "./recipeSuggestion.js";

// HTMLの部品を取得する
const calendarHeading = document.getElementById("calendar-heading");
const calendarDays = document.getElementById("calendar-days");

const selectedHeading = document.getElementById("selected-heading");
const selectedEmpty = document.getElementById("selected-empty");
const selectedList = document.getElementById("selected-list");

const planForm = document.getElementById("plan-form");
const planFormHeading = document.getElementById("plan-form-heading");
const planDateInput = document.getElementById("plan-date");
const planTimeSelect = document.getElementById("plan-time");
const planNameInput = document.getElementById("plan-name");
const planNames = document.getElementById("plan-names");
const planIngredientsInput = document.getElementById("plan-ingredients");
const planSubmit = document.getElementById("plan-submit");
const planCancel = document.getElementById("plan-cancel");

const othersCount = document.getElementById("others-count");
const othersEmpty = document.getElementById("others-empty");
const othersList = document.getElementById("others-list");

const suggestionCount = document.getElementById("suggestion-count");
const suggestionFilter = document.getElementById("suggestion-filter");
const suggestionIngredient = document.getElementById("suggestion-ingredient");
const suggestionNote = document.getElementById("suggestion-note");
const suggestionList = document.getElementById("suggestion-list");
const suggestionMore = document.getElementById("suggestion-more");

// 提案を一度に表示する件数
const SUGGESTION_PAGE_SIZE = 10;

const today = toDateText(new Date());

let plans = [];
let selectedDate = today;
let shownMonth = toDate(today);
let editingPlanId = null;

// 提案から入力した場合に、家にある食材のキーが入る
let stockKeysFromSuggestion = new Set();

let suggestions = [];
let shownSuggestionCount = SUGGESTION_PAGE_SIZE;
let recipesPromise = null;

// 「豚バラ（200g）、大根」を、食材名と量の配列にする
function parseIngredients(text) {
    return text
        .split(/[、,，]/)
        .map(value => value.trim())
        .filter(value => value !== "")
        .map(value => {
            const match = value.match(/^(.+?)\s*[（(](.+)[）)]$/);

            return match
                ? { name: match[1], quantity: match[2].trim() }
                : { name: value, quantity: "" };
        });
}

function formatIngredient({ name, quantity }) {
    return quantity === "" ? name : `${name}（${quantity}）`;
}

// 入力欄を、新しく書く状態に戻す
function resetForm() {
    editingPlanId = null;
    stockKeysFromSuggestion = new Set();
    planForm.reset();
    planDateInput.value = selectedDate;
    planFormHeading.textContent = "献立を書く";
    planSubmit.textContent = "献立に追加";
    planCancel.hidden = true;
}

// 書きかけの内容があるか（変更中も含む）
function hasDraft() {
    return editingPlanId !== null
        || planNameInput.value.trim() !== ""
        || planIngredientsInput.value.trim() !== "";
}

function selectDate(dateText) {
    const date = toDate(dateText);
    selectedDate = dateText;
    shownMonth = new Date(date.getFullYear(), date.getMonth(), 1);
}

// 献立の内容を入力欄に入れ、変更できるようにする
function startEditing(plan) {
    selectDate(plan.date);
    resetForm();
    editingPlanId = plan.id;
    planTimeSelect.value = plan.time;
    planNameInput.value = plan.name;
    planIngredientsInput.value =
        plan.ingredients.map(formatIngredient).join("、");
    planFormHeading.textContent = `「${plan.name}」を変更`;
    planSubmit.textContent = "変更を保存";
    planCancel.hidden = false;
    render();
    planForm.scrollIntoView({ block: "start" });
    planNameInput.focus({ preventScroll: true });
}

async function refresh() {
    plans = (await loadPlans()).sort((a, b) =>
        a.date.localeCompare(b.date)
        // 昼（lunch）を夜（dinner）より先にする
        || b.time.localeCompare(a.time)
        || Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
    render();
    await refreshSuggestions();
}

// レシピ検索と同じデータを読み込む（ページを開いて最初の1回だけ）
function getRecipes() {
    recipesPromise ??= Promise
        .all([
            loadRecipes(),
            // 読み替え表が読めなくても、カタカナの食材では提案できる
            loadAliases().catch(() => new Map())
        ])
        .then(([csvRecipes, aliases]) => {
            new RecipeSearch(csvRecipes).applyAdditions(loadAdditions());
            return { csvRecipes, aliases };
        })
        .catch(error => {
            // 次の操作でもう一度読み込めるようにする
            recipesPromise = null;
            throw error;
        });

    return recipesPromise;
}

// 今の在庫・献立・作った記録から、提案を作り直す
async function refreshSuggestions() {
    const [items, meals, customCategories] = await Promise.all([
        loadItems(),
        loadMeals(),
        loadCategories()
    ]);
    const stockItems = items.filter(item => item.status === STATUS.IN_STOCK);

    suggestions = [];

    if (stockItems.length > 0) {
        let recipeData;

        try {
            recipeData = await getRecipes();
        } catch (error) {
            // 提案が出せなくても、献立は使えるようにする
            renderSuggestions(
                `料理を提案できませんでした。${error.message}`
            );
            return;
        }

        const lastCookedDates = new Map();

        for (const { name, cookedOn } of meals) {
            if (cookedOn > (lastCookedDates.get(name) ?? "")) {
                lastCookedDates.set(name, cookedOn);
            }
        }

        const recentDate = toDate(today);
        recentDate.setDate(recentDate.getDate() - RECENT_DAYS);

        suggestions = suggestRecipes({
            ...recipeData,
            ownRecipes: [
                ...plans.map(plan => ({
                    name: plan.name,
                    ingredients: plan.ingredients.map(({ name }) => name)
                })),
                ...meals.sort((a, b) =>
                    a.cookedOn.localeCompare(b.cookedOn)
                )
            ],
            stockItems,
            customCategories,
            // これから作る料理は提案しない
            plannedNames: new Set(
                plans
                    .filter(plan => plan.status === PLAN_STATUS.PLANNED)
                    .map(plan => plan.name)
            ),
            lastCookedDates,
            recentLimit: toDateText(recentDate)
        });
    }

    // 選んでいた食材がまだあれば、選んだままにする
    const selected = suggestionIngredient.value;
    const names = new Set(suggestions.flatMap(value => value.stockNames));

    suggestionIngredient.replaceChildren(
        new Option("すべて", ""),
        ...Array.from(names, name => new Option(name, name))
    );
    suggestionIngredient.value = names.has(selected) ? selected : "";
    shownSuggestionCount = SUGGESTION_PAGE_SIZE;

    if (stockItems.length === 0) {
        renderSuggestions(
            "家にある食材がまだありません。"
            + "買い物メモで「買った」を押すと、ここに料理が出ます。"
        );
    } else if (suggestions.length === 0) {
        renderSuggestions("家にある食材を使う料理が見つかりませんでした。");
    } else {
        renderSuggestions(
            "レシピデータにある食材だけで調べています。"
            + "ほかの材料や調味料は、レシピで確かめてください。"
        );
    }
}

// 提案の内容を入力欄に入れる
// 調味料は家にあることが多いので入れない
function useSuggestion(suggestion) {
    resetForm();
    planNameInput.value = suggestion.name;
    planIngredientsInput.value =
        [...suggestion.stockNames, ...suggestion.missing].join("、");
    stockKeysFromSuggestion = new Set(
        suggestion.stockNames.map(toIngredientKey)
    );
    planForm.scrollIntoView({ block: "start" });
    planDateInput.focus({ preventScroll: true });
}

function createSuggestionElement(suggestion) {
    const element = document.createElement("li");
    const text = document.createElement("div");
    text.className = "item-text";

    const name = document.createElement("strong");
    name.textContent = suggestion.name;
    text.appendChild(name);

    const details = [`家にある：${suggestion.stockNames.join("、")}`];

    if (suggestion.missing.length > 0) {
        details.push(`買い足す：${suggestion.missing.join("、")}`);
    }

    if (suggestion.missingSeasonings.length > 0) {
        details.push(
            `使う調味料：${suggestion.missingSeasonings.join("、")}`
        );
    }

    if (suggestion.lastCookedOn !== null) {
        details.push(
            `前に作った日：${formatShortDate(suggestion.lastCookedOn)}`
        );
    }

    for (const value of details) {
        const detail = document.createElement("span");
        detail.textContent = value;
        text.appendChild(detail);
    }

    const actions = document.createElement("div");
    actions.className = "item-actions";
    actions.appendChild(createButton(
        "献立に入れる",
        `${suggestion.name}：献立に入れる`,
        "",
        () => useSuggestion(suggestion)
    ));

    element.append(text, actions);
    return element;
}

function renderSuggestions(note = suggestionNote.textContent) {
    const selected = suggestionIngredient.value;
    const matched = suggestions.filter(suggestion =>
        selected === "" || suggestion.stockNames.includes(selected)
    );

    suggestionNote.textContent = note;
    suggestionCount.textContent = `${matched.length}品`;
    suggestionFilter.hidden = suggestions.length === 0;
    suggestionMore.hidden = matched.length <= shownSuggestionCount;
    suggestionList.replaceChildren(
        ...matched.slice(0, shownSuggestionCount).map(createSuggestionElement)
    );
}

function renderCalendar() {
    const year = shownMonth.getFullYear();
    const month = shownMonth.getMonth();
    const lastDay = new Date(year, month + 1, 0).getDate();

    calendarHeading.textContent = `${year}年${month + 1}月`;

    const days = Array.from({ length: lastDay }, (_, index) => {
        const date = new Date(year, month, index + 1);
        const dateText = toDateText(date);
        const dayPlans = plans.filter(plan => plan.date === dateText);
        const plannedCount = dayPlans.filter(
            plan => plan.status === PLAN_STATUS.PLANNED
        ).length;
        const cookedCount = dayPlans.length - plannedCount;

        const label = [`${month + 1}月${index + 1}日`];

        if (plannedCount > 0) {
            label.push(`献立${plannedCount}件`);
        }

        if (cookedCount > 0) {
            label.push(`作った料理${cookedCount}件`);
        }

        const button = createButton(
            String(index + 1),
            label.join("、"),
            "calendar-day",
            () => perform(async () => {
                selectDate(dateText);

                // 書きかけの内容は消さず、新しく書く献立の日付だけを合わせる
                // 変更中の献立は、見るだけのつもりで日付が変わらないようにする
                if (!hasDraft()) {
                    resetForm();
                } else if (editingPlanId === null) {
                    planDateInput.value = dateText;
                }

                await refresh();
                return "";
            })
        );
        button.setAttribute("aria-pressed", String(dateText === selectedDate));

        if (dateText === today) {
            button.setAttribute("aria-current", "date");
        }

        // 1日の曜日に合わせて、始まりの位置をずらす
        if (index === 0) {
            button.style.gridColumnStart = date.getDay() + 1;
        }

        const mark = document.createElement("span");
        mark.textContent =
            (plannedCount > 0 ? "●" : "") + (cookedCount > 0 ? "✓" : "");
        button.appendChild(mark);
        return button;
    });

    calendarDays.replaceChildren(...days);
}

// 食材ごとに、買い物メモに出すかどうかを選べるようにする
function createIngredientList(plan) {
    const list = document.createElement("ul");
    list.className = "ingredient-checks";

    for (const ingredient of plan.ingredients) {
        const element = document.createElement("li");
        const label = document.createElement("label");
        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.checked = ingredient.isNeeded;
        checkbox.addEventListener("change", () => perform(async () => {
            await setIngredientNeeded(
                plan.id, ingredient.name, checkbox.checked
            );
            await refresh();
            return checkbox.checked
                ? `「${ingredient.name}」を買い物メモに出します。`
                : `「${ingredient.name}」を買い物メモから外しました。`;
        }));

        label.append(checkbox, formatIngredient(ingredient));
        element.appendChild(label);
        list.appendChild(element);
    }

    return list;
}

// 献立1件分の表示を作る
function createPlanElement(plan) {
    const element = document.createElement("li");
    const isPlanned = plan.status === PLAN_STATUS.PLANNED;

    const text = document.createElement("div");
    text.className = "item-text";

    const name = document.createElement("strong");
    name.textContent = plan.name;

    const detail = document.createElement("span");
    detail.textContent =
        `${formatShortDate(plan.date)} ${MEAL_TIMES[plan.time]}`
        + (isPlanned ? "" : " ／ 作った");
    text.append(name, detail);
    element.appendChild(text);

    const dateEditor = createDateEditor(plan.name, plan, value =>
        perform(async () => {
            await changePlanDate(plan.id, value);

            // 移した先の日を開き、変わったことが見えるようにする
            selectDate(value.date);

            if (editingPlanId === plan.id) {
                // 変更中の献立なら、保存したときに前の日付へ戻らないようにする
                planDateInput.value = value.date;
                planTimeSelect.value = value.time;
            } else if (!hasDraft()) {
                resetForm();
            }

            await refresh();
            selectedHeading.scrollIntoView({ block: "start" });

            return `「${plan.name}」を${formatShortDate(value.date)}の`
                + `${MEAL_TIMES[value.time]}に変えました。`;
        })
    );

    if (!isPlanned) {
        if (plan.ingredients.length > 0) {
            const ingredients = document.createElement("span");
            ingredients.textContent =
                plan.ingredients.map(formatIngredient).join("、");
            text.appendChild(ingredients);
        }

        const cookedActions = document.createElement("div");
        cookedActions.className = "item-actions";
        cookedActions.appendChild(dateEditor.button);
        element.append(cookedActions, dateEditor.form);
        return element;
    }

    if (plan.ingredients.length > 0) {
        const guide = document.createElement("span");
        guide.textContent = plan.date < today
            ? "日付を過ぎたので、買い物メモには出ません。"
            : "チェックした食材が買い物メモに出ます。";
        text.appendChild(guide);
        element.appendChild(createIngredientList(plan));
    }

    const actions = document.createElement("div");
    actions.className = "item-actions";

    // 作った日と使い切った食材は、記録のページで確かめる
    const cookLink = document.createElement("a");
    cookLink.className = "button-link";
    cookLink.href = `./cooked.html#plan=${encodeURIComponent(plan.id)}`;
    cookLink.textContent = "作った";
    cookLink.setAttribute("aria-label", `${plan.name}：作った`);

    actions.append(
        cookLink,
        dateEditor.button,
        createButton("料理・食材を変える", `${plan.name}：料理・食材を変える`, "secondary-button", () =>
            startEditing(plan)
        ),
        createButton("削除", `${plan.name}：削除`, "danger-button", () => {
            if (!confirm(`「${plan.name}」の献立を削除しますか？`)) {
                return;
            }

            perform(async () => {
                await deletePlan(plan.id);

                if (editingPlanId === plan.id) {
                    resetForm();
                }

                await refresh();
                return `「${plan.name}」の献立を削除しました。`;
            });
        })
    );
    element.append(actions, dateEditor.form);
    return element;
}

function render() {
    renderCalendar();

    const selectedPlans = plans.filter(plan => plan.date === selectedDate);
    const otherPlans = plans.filter(plan =>
        plan.date !== selectedDate && plan.status === PLAN_STATUS.PLANNED
    );

    selectedHeading.textContent = `${formatShortDate(selectedDate)}の献立`;
    selectedEmpty.hidden = selectedPlans.length > 0;
    selectedList.replaceChildren(...selectedPlans.map(createPlanElement));

    othersCount.textContent = `${otherPlans.length}件`;
    othersEmpty.hidden = otherPlans.length > 0;
    othersList.replaceChildren(...otherPlans.map(createPlanElement));

    const names = new Set(plans.map(plan => plan.name));
    planNames.replaceChildren(
        ...Array.from(names, name => new Option("", name))
    );
}

function moveMonth(amount) {
    shownMonth = new Date(
        shownMonth.getFullYear(),
        shownMonth.getMonth() + amount,
        1
    );
    renderCalendar();
}

document.getElementById("previous-month")
    .addEventListener("click", () => moveMonth(-1));
document.getElementById("next-month")
    .addEventListener("click", () => moveMonth(1));

planCancel.addEventListener("click", resetForm);

suggestionIngredient.addEventListener("change", () => {
    shownSuggestionCount = SUGGESTION_PAGE_SIZE;
    renderSuggestions();
});

suggestionMore.addEventListener("click", () => {
    shownSuggestionCount += SUGGESTION_PAGE_SIZE;
    renderSuggestions();
});

// 献立を保存する
planForm.addEventListener("submit", event => {
    event.preventDefault();

    perform(async () => {
        const isEditing = editingPlanId !== null;
        const plan = await savePlan(editingPlanId, {
            date: planDateInput.value,
            time: planTimeSelect.value,
            name: planNameInput.value,
            ingredients: parseIngredients(planIngredientsInput.value)
                .map(ingredient => ({
                    ...ingredient,
                    // 家にある食材は、買い物メモに出さない
                    isNeeded: !stockKeysFromSuggestion.has(
                        toIngredientKey(ingredient.name)
                    )
                }))
        });

        requestPersistence();
        selectDate(plan.date);
        resetForm();
        await refresh();

        return `${formatShortDate(plan.date)}の「${plan.name}」を`
            + (isEditing ? "変更しました。" : "献立に追加しました。");
    });
});

// 起動時の表示
resetForm();
perform(async () => {
    await refresh();
    return "";
}).then(() => startFolderSync(refresh));

registerServiceWorker();
