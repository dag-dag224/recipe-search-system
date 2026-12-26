import {
    MEAL_TIMES,
    PLAN_STATUS,
    STATUS,
    addItem,
    exportData,
    importData,
    loadCategories,
    loadItems,
    loadPlans,
    markBought,
    markUsed,
    removeFromMemo,
    returnToMemo,
    returnToStock,
    saveCategory
} from "./shoppingStorage.js";
import {
    CATEGORIES,
    OTHER_CATEGORY,
    getCategory,
    toIngredientKey
} from "./ingredientCategory.js";
import { startFolderSync } from "./folderPanel.js";
import { registerServiceWorker } from "./serviceWorker.js";
import {
    createButton,
    formatShortDate,
    perform,
    requestPersistence,
    toDateText
} from "./common.js";

// HTMLの部品を取得する
const itemForm = document.getElementById("item-form");
const itemNameInput = document.getElementById("item-name");
const itemQuantityInput = document.getElementById("item-quantity");

const periodSelect = document.getElementById("period");
const toBuyCount = document.getElementById("to-buy-count");
const toBuyEmpty = document.getElementById("to-buy-empty");
const toBuyGroups = document.getElementById("to-buy-groups");

const exportButton = document.getElementById("export-button");
const importButton = document.getElementById("import-button");
const importFile = document.getElementById("import-file");

// 在庫と使い切った食材の表示方法
const stockSections = [
    {
        status: STATUS.IN_STOCK,
        name: "in-stock",
        dateKey: "boughtAt",
        dateLabel: "購入",
        newestFirst: false,
        actions: [
            {
                label: "使い切った",
                run: item => markUsed(item.id),
                message: "を使い切った食材に移しました。"
            },
            {
                label: "メモに戻す",
                className: "secondary-button",
                run: item => returnToMemo(item.id, toDateText(new Date())),
                message: "を買い物メモに戻しました。"
            }
        ]
    },
    {
        status: STATUS.USED,
        name: "used",
        dateKey: "usedAt",
        dateLabel: "使い切り",
        newestFirst: true,
        actions: [
            {
                label: "在庫に戻す",
                className: "secondary-button",
                run: item => returnToStock(item.id),
                message: "を家にある食材に戻しました。"
            }
        ]
    }
];

// 操作のあと、画面を最新の状態にする
function performAndRender(action) {
    return perform(async () => {
        const message = await action();
        await render();
        return message;
    });
}

// 直接追加した分と献立の食材を、食材ごとに1行へまとめる
function createMemoRows(items, plans) {
    const rows = new Map();

    function getRow(name) {
        const key = toIngredientKey(name);

        if (!rows.has(key)) {
            rows.set(key, {
                name,
                quantities: [],
                itemIds: [],
                planIds: [],
                notes: []
            });
        }

        return rows.get(key);
    }

    const today = new Date();
    const todayText = toDateText(today);
    let lastDate = null;

    if (periodSelect.value !== "all") {
        lastDate = toDateText(new Date(
            today.getFullYear(),
            today.getMonth(),
            today.getDate() + Number(periodSelect.value) - 1
        ));
    }

    const targetPlans = plans
        .filter(plan =>
            plan.status === PLAN_STATUS.PLANNED
            && plan.date >= todayText
            && (lastDate === null || plan.date <= lastDate)
        )
        .sort((a, b) =>
            a.date.localeCompare(b.date) || b.time.localeCompare(a.time)
        );

    for (const plan of targetPlans) {
        for (const ingredient of plan.ingredients) {
            if (!ingredient.isNeeded) {
                continue;
            }

            const row = getRow(ingredient.name);
            const quantity = ingredient.quantity === ""
                ? ""
                : `（${ingredient.quantity}）`;

            row.planIds.push(plan.id);
            row.notes.push(
                `${formatShortDate(plan.date)}${MEAL_TIMES[plan.time]} `
                + plan.name + quantity
            );

            if (ingredient.quantity !== "") {
                row.quantities.push(ingredient.quantity);
            }
        }
    }

    const directItems = items
        .filter(item => item.status === STATUS.TO_BUY)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

    for (const item of directItems) {
        const row = getRow(item.name);
        row.itemIds.push(item.id);

        if (item.quantity !== "") {
            row.quantities.push(item.quantity);
        }

        if (item.quantity !== "" || row.planIds.length > 0) {
            row.notes.push(
                "直接追加"
                + (item.quantity === "" ? "" : `（${item.quantity}）`)
            );
        }
    }

    return [...rows.values()];
}

// 買うもの1行分の表示を作る
function createMemoElement(row, category, isInStock) {
    const element = document.createElement("li");
    const text = document.createElement("div");
    text.className = "item-text";

    const name = document.createElement("strong");
    name.textContent = row.name;
    text.appendChild(name);

    if (isInStock) {
        const badge = document.createElement("em");
        badge.className = "stock-badge";
        badge.textContent = "家にあり";
        name.after(badge);
    }

    for (const note of row.notes) {
        const detail = document.createElement("span");
        detail.textContent = note;
        text.appendChild(detail);
    }

    const target = {
        name: row.name,
        quantity: row.quantities.join("＋"),
        itemIds: row.itemIds,
        planIds: row.planIds
    };

    const actions = document.createElement("div");
    actions.className = "item-actions";
    actions.append(
        createButton("買った", `${row.name}：買った`, "", () =>
            performAndRender(async () => {
                await markBought(target);
                return `「${row.name}」を家にある食材に移しました。`;
            })
        ),
        createButton("買わない", `${row.name}：買わない`, "secondary-button", () =>
            performAndRender(async () => {
                await removeFromMemo(target);
                return `「${row.name}」を買い物メモから外しました。`;
            })
        )
    );

    const details = document.createElement("details");
    details.className = "category-change";

    const summary = document.createElement("summary");
    summary.textContent = "分類を変える";

    const select = document.createElement("select");
    select.setAttribute("aria-label", `${row.name}の分類`);
    select.append(...CATEGORIES.map(value => new Option(value, value)));
    select.value = category;
    select.addEventListener("change", () =>
        performAndRender(async () => {
            await saveCategory(row.name, select.value);
            return `「${row.name}」を「${select.value}」に分類しました。`;
        })
    );

    details.append(summary, select);
    element.append(text, actions, details);
    return element;
}

// 買うものを分類ごとに表示する
function renderMemo(items, plans, customCategories) {
    const rows = createMemoRows(items, plans);
    const stockKeys = new Set(
        items
            .filter(item => item.status === STATUS.IN_STOCK)
            .map(item => toIngredientKey(item.name))
    );
    const groups = new Map(CATEGORIES.map(category => [category, []]));

    for (const row of rows) {
        const category = getCategory(row.name, customCategories);
        (groups.get(category) ?? groups.get(OTHER_CATEGORY)).push(row);
    }

    toBuyCount.textContent = `${rows.length}件`;
    toBuyEmpty.hidden = rows.length > 0;
    toBuyGroups.replaceChildren();

    for (const [category, groupRows] of groups) {
        if (groupRows.length === 0) {
            continue;
        }

        const heading = document.createElement("h3");
        heading.className = "category-heading";
        heading.textContent = category;

        const list = document.createElement("ul");
        list.className = "item-list";
        list.append(...groupRows.map(row => createMemoElement(
            row,
            category,
            stockKeys.has(toIngredientKey(row.name))
        )));

        toBuyGroups.append(heading, list);
    }
}

// 在庫・使い切った食材1件分の表示を作る
function createStockElement(item, section) {
    const element = document.createElement("li");

    const text = document.createElement("div");
    text.className = "item-text";

    const name = document.createElement("strong");
    name.textContent = item.name;

    const date = new Date(item[section.dateKey]).toLocaleDateString("ja-JP");
    const detail = document.createElement("span");
    detail.textContent =
        (item.quantity === "" ? "" : `${item.quantity} ／ `)
        + `${section.dateLabel}：${date}`;
    text.append(name, detail);

    const buttons = document.createElement("div");
    buttons.className = "item-actions";
    buttons.append(...section.actions.map(action => createButton(
        action.label,
        `${item.name}：${action.label}`,
        action.className ?? "",
        () => performAndRender(async () => {
            await action.run(item);
            return `「${item.name}」${action.message}`;
        })
    )));

    element.append(text, buttons);
    return element;
}

function renderStock(items) {
    for (const section of stockSections) {
        const direction = section.newestFirst ? -1 : 1;
        const sectionItems = items
            .filter(item => item.status === section.status)
            .sort((a, b) => direction * (
                Date.parse(a[section.dateKey])
                - Date.parse(b[section.dateKey])
            ));

        document.getElementById(`${section.name}-count`).textContent =
            `${sectionItems.length}件`;
        document.getElementById(`${section.name}-empty`).hidden =
            sectionItems.length > 0;
        document.getElementById(`${section.name}-list`).replaceChildren(
            ...sectionItems.map(item => createStockElement(item, section))
        );
    }
}

// DBの内容を画面に表示する
async function render() {
    const [items, plans, customCategories] = await Promise.all([
        loadItems(),
        loadPlans(),
        loadCategories()
    ]);

    renderMemo(items, plans, customCategories);
    renderStock(items);
}

periodSelect.addEventListener("change", () =>
    performAndRender(async () => "")
);

// 献立にないものを、買い物メモに直接追加する
itemForm.addEventListener("submit", event => {
    event.preventDefault();

    performAndRender(async () => {
        const item = await addItem(
            itemNameInput.value,
            itemQuantityInput.value
        );

        itemForm.reset();
        itemNameInput.focus();
        requestPersistence();

        return `「${item.name}」を買い物メモに追加しました。`;
    });
});

// 記録をファイルに書き出す
exportButton.addEventListener("click", () => perform(async () => {
    const text = await exportData();
    const url = URL.createObjectURL(
        new Blob([text], { type: "application/json" })
    );

    const link = document.createElement("a");
    link.href = url;
    link.download = "kaimono-memo.json";
    link.click();

    // ダウンロードが始まってから片付ける
    setTimeout(() => URL.revokeObjectURL(url), 10000);

    return "記録の書き出しを開始しました。";
}));

// 書き出したファイルを読み込む
importButton.addEventListener("click", () => importFile.click());

importFile.addEventListener("change", () => {
    const file = importFile.files[0];

    if (!file) {
        return;
    }

    performAndRender(async () => {
        const text = await file.text();

        // 同じファイルをもう一度選べるようにする
        importFile.value = "";

        const count = await importData(text);
        return `${count}件の記録を読み込みました。`;
    });
});

// 起動時の表示
performAndRender(async () => "").then(() => startFolderSync(render));

registerServiceWorker();
