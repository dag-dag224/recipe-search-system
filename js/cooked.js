import {
    MEAL_TIMES,
    PLAN_STATUS,
    STATUS,
    addMeal,
    changeMealDate,
    deleteMeal,
    loadItems,
    loadMeals,
    loadPlan
} from "./shoppingStorage.js";
import { startFolderSync } from "./folderPanel.js";
import { registerServiceWorker } from "./serviceWorker.js";
import { toIngredientKey } from "./ingredientCategory.js";
import {
    createDateEditor,
    perform,
    requestPersistence,
    toDateText
} from "./common.js";

// HTMLの部品を取得する
const mealForm = document.getElementById("meal-form");
const mealNameInput = document.getElementById("meal-name");
const mealNames = document.getElementById("meal-names");
const mealDateInput = document.getElementById("meal-date");
const mealTimeSelect = document.getElementById("meal-time");
const otherIngredientsInput = document.getElementById("other-ingredients");

const stockEmpty = document.getElementById("stock-empty");
const stockList = document.getElementById("stock-list");

const mealsCount = document.getElementById("meals-count");
const mealsEmpty = document.getElementById("meals-empty");
const mealsList = document.getElementById("meals-list");

const planNote = document.getElementById("plan-note");

// 献立から開いた場合に、その献立のidが入る
let currentPlanId = null;

// 作った日と昼・夜を、今の日時に合わせる
function resetDateAndTime() {
    const now = new Date();

    mealDateInput.value = toDateText(now);
    mealTimeSelect.value = now.getHours() < 16 ? "lunch" : "dinner";
}

// 家にある食材と、使ったかどうかの選択欄を表示する
async function renderStock() {
    const items = (await loadItems())
        .filter(item => item.status === STATUS.IN_STOCK)
        .sort((a, b) => Date.parse(a.boughtAt) - Date.parse(b.boughtAt));

    // 選んでいる途中で一覧を作り直しても、選んだ内容を残す
    const selected = new Map(
        Array.from(stockList.querySelectorAll("select"), select => [
            select.dataset.itemId, select.value
        ])
    );

    stockEmpty.hidden = items.length > 0;
    stockList.replaceChildren(...items.map(item => {
        const element = document.createElement("li");

        const label = document.createElement("label");
        label.htmlFor = `stock-${item.id}`;
        label.textContent = item.quantity === ""
            ? item.name
            : `${item.name}（${item.quantity}）`;

        const select = document.createElement("select");
        select.id = `stock-${item.id}`;
        select.dataset.itemId = item.id;
        select.dataset.itemName = item.name;
        select.append(
            new Option("使っていない", ""),
            new Option("使った（残りあり）", "partly"),
            new Option("使い切った", "all")
        );
        select.value = selected.get(item.id) ?? "";

        element.append(label, select);
        return element;
    }));
}

// 献立から開いた場合、その内容を入力欄に入れる
async function fillFromPlan() {
    const planId = new URLSearchParams(location.hash.slice(1)).get("plan");

    if (planId === null) {
        return;
    }

    const plan = await loadPlan(planId);

    if (plan?.status !== PLAN_STATUS.PLANNED) {
        throw new Error("この献立は、削除されたか記録済みです。");
    }

    currentPlanId = plan.id;
    mealNameInput.value = plan.name;
    mealDateInput.value = plan.date;
    mealTimeSelect.value = plan.time;
    planNote.hidden = false;

    const selects = Array.from(stockList.querySelectorAll("select"));
    const others = [];

    // 家にある食材は「使った」にし、ない食材は入力欄に入れる
    for (const { name } of plan.ingredients) {
        const key = toIngredientKey(name);
        const select = selects.find(value =>
            toIngredientKey(value.dataset.itemName) === key
        );

        if (select) {
            select.value = "partly";
        } else {
            others.push(name);
        }
    }

    otherIngredientsInput.value = others.join("、");
}

function formatDate(date) {
    return date.replaceAll("-", "/");
}

// 1回分の記録の表示を作る
function createHistoryElement(meal) {
    const element = document.createElement("li");
    const dateText =
        `${formatDate(meal.cookedOn)} ${MEAL_TIMES[meal.time]}`;

    const text = document.createElement("div");
    text.className = "item-text";
    text.append(dateText);

    if (meal.ingredients.length > 0) {
        const ingredients = document.createElement("span");
        ingredients.textContent = meal.ingredients.join("、");
        text.appendChild(ingredients);
    }

    const actions = document.createElement("div");
    actions.className = "item-actions";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "danger-button";
    button.textContent = "削除";
    button.setAttribute("aria-label", `${meal.name} ${dateText}：削除`);
    button.addEventListener("click", () => {
        if (!confirm(`「${meal.name}」（${dateText}）の記録を削除しますか？`)) {
            return;
        }

        perform(async () => {
            await deleteMeal(meal.id);
            await renderMeals();
            return `「${meal.name}」の記録を1件削除しました。`;
        });
    });

    const dateEditor = createDateEditor(
        `${meal.name} ${dateText}`,
        { date: meal.cookedOn, time: meal.time },
        value => perform(async () => {
            await changeMealDate(meal.id, value);
            await renderMeals();
            showHistory(meal.id);

            return `「${meal.name}」の作った日を`
                + `${formatDate(value.date)} ${MEAL_TIMES[value.time]}に変えました。`;
        })
    );
    dateEditor.button.dataset.mealId = meal.id;

    actions.append(dateEditor.button, button);
    element.append(text, actions, dateEditor.form);
    return element;
}

// 直した記録を開いて見せる（一覧を作り直すと、並び順が変わり閉じるため）
function showHistory(mealId) {
    const button = mealsList.querySelector(
        `[data-meal-id="${CSS.escape(mealId)}"]`
    );

    button.closest("details").open = true;
    button.focus({ preventScroll: true });
    button.closest("li").scrollIntoView({ block: "center" });
}

// 同じ料理名の記録をまとめて表示する
async function renderMeals() {
    const meals = (await loadMeals()).sort((a, b) =>
        b.cookedOn.localeCompare(a.cookedOn)
        || Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
    const groups = new Map();

    for (const meal of meals) {
        if (!groups.has(meal.name)) {
            groups.set(meal.name, []);
        }

        groups.get(meal.name).push(meal);
    }

    mealsCount.textContent = `${groups.size}品`;
    mealsEmpty.hidden = groups.size > 0;
    mealNames.replaceChildren(
        ...Array.from(groups.keys(), name => new Option("", name))
    );

    mealsList.replaceChildren(...Array.from(groups, ([name, history]) => {
        const element = document.createElement("li");

        const text = document.createElement("div");
        text.className = "item-text";

        const title = document.createElement("strong");
        title.textContent = name;

        const summaryText = document.createElement("span");
        summaryText.textContent =
            `${history.length}回 ／ 最後に作った日：`
            + formatDate(history[0].cookedOn);

        text.append(title, summaryText);

        const details = document.createElement("details");
        details.className = "meal-history";

        const summary = document.createElement("summary");
        summary.textContent = "作った日を見る・直す";

        const list = document.createElement("ul");
        list.append(...history.map(createHistoryElement));

        details.append(summary, list);
        element.append(text, details);
        return element;
    }));
}

// 作った料理を記録する
mealForm.addEventListener("submit", event => {
    event.preventDefault();

    perform(async () => {
        const selects = Array.from(stockList.querySelectorAll("select"))
            .filter(select => select.value !== "");

        const otherIngredients = otherIngredientsInput.value
            .split(/[、,，]/)
            .map(name => name.trim())
            .filter(name => name !== "");

        const usedItemIds = selects
            .filter(select => select.value === "all")
            .map(select => select.dataset.itemId);

        const meal = await addMeal({
            name: mealNameInput.value,
            cookedOn: mealDateInput.value,
            time: mealTimeSelect.value,
            ingredients: [
                ...selects.map(select => select.dataset.itemName),
                ...otherIngredients
            ],
            usedItemIds,
            planId: currentPlanId
        });

        // 再読み込みしても、同じ献立を二重に記録しないようにする
        currentPlanId = null;
        planNote.hidden = true;
        history.replaceState(null, "", location.pathname);

        mealForm.reset();
        stockList.replaceChildren();
        resetDateAndTime();
        await renderStock();
        await renderMeals();

        requestPersistence();

        return `「${meal.name}」を記録しました。`;
    });
});

// 起動時の表示
resetDateAndTime();
perform(async () => {
    await renderStock();
    await renderMeals();
    await fillFromPlan();
    return "";
}).then(() => startFolderSync(async () => {
    await renderStock();
    await renderMeals();
}));

registerServiceWorker();
