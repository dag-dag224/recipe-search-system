// 献立・買い物メモ・在庫・作った記録を、ブラウザー内のDB（IndexedDB）に保存する
// 保存先を変えるときは、このファイルだけを書き換える

import { getRecordTime, planMerge, toDeletionId } from "./dataMerge.js";
import { CATEGORIES, toIngredientKey } from "./ingredientCategory.js";

const DB_NAME = "recipeWeb.shopping";
const DB_VERSION = 4;

// 保存場所の名前と、1件ずつを区別する項目
// sinceは、その保存場所を追加したDBのバージョン
const STORES = {
    items: { keyPath: "id", since: 1 },
    meals: { keyPath: "id", since: 2 },
    plans: { keyPath: "id", since: 3 },
    categories: { keyPath: "key", since: 3 },
    // 消した記録の印（フォルダのファイルから戻ってこないようにする）
    deletions: { keyPath: "id", since: 4 }
};

// 書き出しファイルの形式
const EXPORT_FORMAT = "recipeWeb.shopping";
// 1：食材だけ　2：作った記録を追加　3：献立と分類を追加
// 4：消した記録の印を追加
const EXPORT_VERSION = 4;

// 食材の状態
export const STATUS = {
    TO_BUY: "to_buy",
    IN_STOCK: "in_stock",
    USED: "used"
};

// 献立の状態
export const PLAN_STATUS = {
    PLANNED: "planned",
    COOKED: "cooked"
};

// 昼・夜の区別
export const MEAL_TIMES = {
    lunch: "昼",
    dinner: "夜"
};

let databasePromise = null;

let dataListener = () => {};

// 記録が変わるたびに呼ぶ処理を決める
export function onDataChanged(listener) {
    dataListener = listener;
}

// DBを開く（初回は保存場所も作る）
function openDatabase() {
    if (databasePromise === null) {
        databasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            // 今あるデータを残したまま、足りない保存場所だけを作る
            request.onupgradeneeded = event => {
                for (const [name, store] of Object.entries(STORES)) {
                    if (event.oldVersion < store.since) {
                        request.result.createObjectStore(name, {
                            keyPath: store.keyPath
                        });
                    }
                }
            };

            request.onsuccess = () => {
                const database = request.result;

                // 別のタブでのDB更新を妨げないようにする
                database.onversionchange = () => {
                    database.close();
                    databasePromise = null;
                };

                resolve(database);
            };
            request.onerror = () => reject(request.error);
            request.onblocked = () => reject(new Error("blocked"));
        }).catch(error => {
            // 次の操作でもう一度開けるようにする
            databasePromise = null;
            throw new Error(
                "ブラウザー内のDBを開けませんでした。"
                + "このアプリの他のタブを閉じて、"
                + "ページを再読み込みしてください。",
                { cause: error }
            );
        });
    }

    return databasePromise;
}

// DBへの依頼が終わるのを待つ
function waitFor(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// 1つのまとまりとしてDBを操作する
// 途中で失敗した場合は、すべての変更が取り消される
// actionの中では、DBへの依頼以外を待たないこと
async function runTransaction(mode, action, isNotified = true) {
    const database = await openDatabase();
    const names = Object.keys(STORES);

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(names, mode);
        const stores = Object.fromEntries(
            names.map(name => [name, transaction.objectStore(name)])
        );
        let result;

        transaction.oncomplete = () => {
            resolve(result);

            if (mode === "readwrite" && isNotified) {
                dataListener();
            }
        };
        transaction.onabort = () => reject(new Error(
            "データを保存または読み込みできませんでした。"
            + "ブラウザーの空き容量や保存設定を確認してください。",
            { cause: transaction.error }
        ));

        action(stores).then(
            value => {
                result = value;
            },
            () => {
                try {
                    transaction.abort();
                } catch {
                    // すでに取り消されている場合は何もしない
                }
            }
        );
    });
}

// すべての保存場所の中身を読む
async function readAll(stores) {
    const result = {};

    for (const name of Object.keys(STORES)) {
        result[name] = await waitFor(stores[name].getAll());
    }

    return result;
}

// 記録を消し、消した印を残す
async function deleteRecord(stores, name, id) {
    const record = await waitFor(stores[name].get(id));

    if (!record) {
        return;
    }

    // 時計がずれていても、消した記録より古い印にならないようにする
    const deletedAt = new Date(
        Math.max(Date.now(), getRecordTime(record))
    ).toISOString();

    await waitFor(stores[name].delete(id));
    await waitFor(stores.deletions.put({
        id: toDeletionId(name, id),
        deletedAt
    }));
}

function createId() {
    const values = crypto.getRandomValues(new Uint32Array(3));
    return Array.from(values, value => value.toString(36)).join("-");
}

// ------------------------------
// 買い物メモ・在庫
// ------------------------------

// すべての食材を取得する
export function loadItems() {
    return runTransaction("readonly", ({ items }) => waitFor(items.getAll()));
}

function createItem(name, quantity, now) {
    return {
        id: createId(),
        name,
        quantity,
        status: STATUS.TO_BUY,
        createdAt: now,
        boughtAt: null,
        usedAt: null,
        updatedAt: now,
        // 献立から買った場合に、その献立を記録する
        planIds: [],
        fromPlan: false
    };
}

// 買い物メモに直接追加する
export async function addItem(name, quantity) {
    const itemName = name.trim();

    if (itemName === "") {
        throw new Error("品名を入力してください。");
    }

    const item = createItem(
        itemName,
        quantity.trim(),
        new Date().toISOString()
    );

    await runTransaction("readwrite", ({ items }) =>
        waitFor(items.add(item))
    );

    return item;
}

// 献立の食材を「買う・買わない」のどちらかにする
// 変更した献立の一覧を返す
async function setNeeded(plans, planIds, name, isNeeded, now) {
    const key = toIngredientKey(name);
    const changedPlans = [];

    for (const id of planIds) {
        const plan = await waitFor(plans.get(id));
        const ingredient = plan?.ingredients.find(
            value => toIngredientKey(value.name) === key
        );

        if (!ingredient || plan.status !== PLAN_STATUS.PLANNED) {
            continue;
        }

        ingredient.isNeeded = isNeeded;
        plan.updatedAt = now;
        await waitFor(plans.put(plan));
        changedPlans.push(plan);
    }

    return changedPlans;
}

// メモの1行を「買った」にする
// 直接追加した分と、献立から来た分をまとめて処理する
export function markBought({ name, quantity, itemIds, planIds }) {
    return runTransaction("readwrite", async ({ items, plans }) => {
        const now = new Date().toISOString();
        const targets = [];

        for (const id of itemIds) {
            const item = await waitFor(items.get(id));

            if (item?.status === STATUS.TO_BUY) {
                targets.push(item);
            }
        }

        const changedPlans = await setNeeded(
            plans, planIds, name, false, now
        );

        // 献立だけから来た食材は、ここで初めて在庫のデータを作る
        if (targets.length === 0 && changedPlans.length > 0) {
            const item = createItem(name, quantity, now);
            item.fromPlan = true;
            targets.push(item);
        }

        for (const [index, item] of targets.entries()) {
            item.status = STATUS.IN_STOCK;
            item.boughtAt = now;
            item.updatedAt = now;
            item.planIds = index === 0
                ? changedPlans.map(plan => plan.id)
                : [];
            await waitFor(items.put(item));
        }
    });
}

// メモの1行を消す（献立そのものは残す）
export function removeFromMemo({ name, itemIds, planIds }) {
    return runTransaction("readwrite", async stores => {
        const { items, plans } = stores;

        for (const id of itemIds) {
            const item = await waitFor(items.get(id));

            if (item?.status === STATUS.TO_BUY) {
                await deleteRecord(stores, "items", id);
            }
        }

        await setNeeded(
            plans, planIds, name, false, new Date().toISOString()
        );
    });
}

// 在庫の食材を買い物メモに戻す
// todayより前の献立はメモに出ないので、戻し先にしない
export function returnToMemo(id, today) {
    return runTransaction("readwrite", async stores => {
        const { items, plans } = stores;
        const item = await waitFor(items.get(id));

        if (item?.status !== STATUS.IN_STOCK) {
            return;
        }

        const now = new Date().toISOString();
        const changedPlans = await setNeeded(
            plans, item.planIds ?? [], item.name, true, now
        );

        // 献立の食材としてメモに出るなら、在庫のデータは要らない
        if (item.fromPlan && changedPlans.some(plan => plan.date >= today)) {
            await deleteRecord(stores, "items", id);
            return;
        }

        item.status = STATUS.TO_BUY;
        item.boughtAt = null;
        item.usedAt = null;
        item.updatedAt = now;
        item.planIds = [];
        item.fromPlan = false;
        await waitFor(items.put(item));
    });
}

// 在庫の食材を使い切った状態にする
async function useUp(items, id, now) {
    const item = await waitFor(items.get(id));

    // 別のタブで変更済みなら、その状態を残す
    if (item?.status !== STATUS.IN_STOCK) {
        return;
    }

    item.status = STATUS.USED;
    item.usedAt = now;
    item.updatedAt = now;
    await waitFor(items.put(item));
}

export function markUsed(id) {
    return runTransaction("readwrite", ({ items }) =>
        useUp(items, id, new Date().toISOString())
    );
}

// 使い切った食材を在庫に戻す
export function returnToStock(id) {
    return runTransaction("readwrite", async ({ items }) => {
        const item = await waitFor(items.get(id));

        if (item?.status !== STATUS.USED) {
            return;
        }

        item.status = STATUS.IN_STOCK;
        item.usedAt = null;
        item.updatedAt = new Date().toISOString();
        await waitFor(items.put(item));
    });
}

// ------------------------------
// 献立
// ------------------------------

export function loadPlans() {
    return runTransaction("readonly", ({ plans }) => waitFor(plans.getAll()));
}

export function loadPlan(id) {
    return runTransaction("readonly", ({ plans }) => waitFor(plans.get(id)));
}

// 献立を保存する（idがnullなら新しく作る）
// ingredientsは { name, quantity } の配列
// isNeededをfalseにした食材は、買い物メモに出さない
export async function savePlan(id, { date, time, name, ingredients }) {
    const now = new Date().toISOString();
    const uniqueIngredients = new Map();

    for (const ingredient of ingredients) {
        const key = toIngredientKey(ingredient.name);

        if (!uniqueIngredients.has(key)) {
            uniqueIngredients.set(key, {
                name: ingredient.name,
                quantity: ingredient.quantity,
                isNeeded: ingredient.isNeeded ?? true
            });
        }
    }

    const plan = {
        id: id ?? createId(),
        date,
        time,
        name: name.trim(),
        ingredients: [...uniqueIngredients.values()],
        status: PLAN_STATUS.PLANNED,
        createdAt: now,
        updatedAt: now
    };

    if (!isValidPlan(plan)) {
        throw new Error("日付・昼か夜か・料理名を入力してください。");
    }

    await runTransaction("readwrite", async ({ plans }) => {
        const current = id === null ? null : await waitFor(plans.get(id));

        if (current) {
            plan.createdAt = current.createdAt;
            plan.status = current.status;

            // 用意済みの食材は、もう一度メモに出さない
            for (const ingredient of current.ingredients) {
                const next = uniqueIngredients.get(
                    toIngredientKey(ingredient.name)
                );

                if (next) {
                    next.isNeeded = ingredient.isNeeded;
                }
            }
        }

        await waitFor(plans.put(plan));
    });

    return plan;
}

export function deletePlan(id) {
    return runTransaction("readwrite", stores =>
        deleteRecord(stores, "plans", id)
    );
}

// 献立の日付と昼・夜だけを変える
// 作った献立なら、その記録の日付もそろえる
export function changePlanDate(id, { date, time }) {
    return changeDates(date, time, async ({ meals, plans }) => {
        const plan = await waitFor(plans.get(id));
        const linkedMeals = (await waitFor(meals.getAll()))
            .filter(meal => meal.planId === id);

        return { plan, meals: linkedMeals };
    });
}

// 作った記録の日付と昼・夜だけを変える
// 元の献立があれば、その日付もそろえる
export function changeMealDate(id, { date, time }) {
    return changeDates(date, time, async ({ meals, plans }) => {
        const meal = await waitFor(meals.get(id));
        const plan = meal?.planId
            ? await waitFor(plans.get(meal.planId))
            : undefined;

        return { plan, meals: meal ? [meal] : [] };
    });
}

// findTargetsで見つけた献立と記録を、同じ日付にする
async function changeDates(date, time, findTargets) {
    if (!isDateOnly(date) || !Object.hasOwn(MEAL_TIMES, time)) {
        throw new Error("日付と、昼か夜かを入力してください。");
    }

    const count = await runTransaction("readwrite", async stores => {
        const updatedAt = new Date().toISOString();
        const targets = await findTargets(stores);

        if (targets.plan) {
            await waitFor(stores.plans.put(
                { ...targets.plan, date, time, updatedAt }
            ));
        }

        for (const meal of targets.meals) {
            await waitFor(stores.meals.put(
                { ...meal, cookedOn: date, time, updatedAt }
            ));
        }

        return targets.meals.length + (targets.plan ? 1 : 0);
    });

    if (count === 0) {
        throw new Error("すでに削除されています。ページを再読み込みしてください。");
    }
}

// 献立の食材を、買い物メモに出すかどうか切り替える
export function setIngredientNeeded(planId, name, isNeeded) {
    return runTransaction("readwrite", ({ plans }) =>
        setNeeded(plans, [planId], name, isNeeded, new Date().toISOString())
    );
}

// ------------------------------
// 分類
// ------------------------------

// 自分で選び直した分類を、Mapで返す
export async function loadCategories() {
    const values = await runTransaction("readonly", ({ categories }) =>
        waitFor(categories.getAll())
    );

    return new Map(values.map(value => [value.key, value.category]));
}

export function saveCategory(name, category) {
    return runTransaction("readwrite", ({ categories }) =>
        waitFor(categories.put({
            key: toIngredientKey(name),
            category,
            updatedAt: new Date().toISOString()
        }))
    );
}

// ------------------------------
// 作った記録
// ------------------------------

export function loadMeals() {
    return runTransaction("readonly", ({ meals }) => waitFor(meals.getAll()));
}

// 献立を「作った」にする。日付と昼・夜は、実際に作ったときに合わせる
export function toCookedPlan(plan, { cookedOn, time }, updatedAt) {
    return {
        ...plan,
        date: cookedOn,
        time,
        status: PLAN_STATUS.COOKED,
        updatedAt
    };
}

// 作った料理を記録し、使い切った食材を在庫から外す
// 献立から来た場合は、その献立を「作った」にする
export async function addMeal(
    { name, cookedOn, time, ingredients, usedItemIds, planId = null }
) {
    const now = new Date().toISOString();
    const meal = {
        id: createId(),
        name: name.trim(),
        cookedOn,
        time,
        ingredients: [...new Set(ingredients)],
        planId,
        createdAt: now
    };

    if (!isValidMeal(meal)) {
        throw new Error("料理名・作った日・昼か夜かを入力してください。");
    }

    await runTransaction("readwrite", async ({ items, meals, plans }) => {
        const plan = planId === null
            ? null
            : await waitFor(plans.get(planId));

        if (plan) {
            await waitFor(plans.put(toCookedPlan(plan, meal, now)));
        }

        await waitFor(meals.add(meal));

        for (const id of usedItemIds) {
            await useUp(items, id, now);
        }
    });

    return meal;
}

// 作った記録を1件削除し、元の献立があれば「まだ」に戻す
export function deleteMeal(id) {
    return runTransaction("readwrite", async stores => {
        const { meals, plans } = stores;
        const meal = await waitFor(meals.get(id));

        if (!meal) {
            return;
        }

        await deleteRecord(stores, "meals", id);

        const plan = meal.planId
            ? await waitFor(plans.get(meal.planId))
            : null;

        if (plan) {
            plan.status = PLAN_STATUS.PLANNED;
            plan.updatedAt = new Date().toISOString();
            await waitFor(plans.put(plan));
        }
    });
}

// ------------------------------
// 書き出し・読み込み
// ------------------------------

// 書き出し用の文字列を作る
export async function exportData() {
    const data = await runTransaction("readonly", readAll);

    return JSON.stringify({
        format: EXPORT_FORMAT,
        version: EXPORT_VERSION,
        exportedAt: new Date().toISOString(),
        ...data
    }, null, 2);
}

function isObject(value) {
    return value !== null && typeof value === "object";
}

function isFilledText(value) {
    return typeof value === "string" && value.trim() !== "";
}

function isDateTime(value) {
    return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function isDateOnly(value) {
    return isDateTime(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTextList(value) {
    return Array.isArray(value)
        && value.every(text => typeof text === "string");
}

function isValidItem(item) {
    return (
        isObject(item)
        && isFilledText(item.id)
        && isFilledText(item.name)
        && typeof item.quantity === "string"
        && Object.values(STATUS).includes(item.status)
        && isDateTime(item.createdAt)
        && isDateTime(item.updatedAt)
        && (item.boughtAt === null || isDateTime(item.boughtAt))
        && (item.usedAt === null || isDateTime(item.usedAt))
        && (item.status === STATUS.TO_BUY || item.boughtAt !== null)
        && (item.status !== STATUS.USED || item.usedAt !== null)
        // 以前の版のデータには、献立の情報がない
        && (item.planIds === undefined || isTextList(item.planIds))
    );
}

function isValidMeal(meal) {
    return (
        isObject(meal)
        && isFilledText(meal.id)
        && isFilledText(meal.name)
        && isDateOnly(meal.cookedOn)
        && Object.hasOwn(MEAL_TIMES, meal.time)
        && isTextList(meal.ingredients)
        && isDateTime(meal.createdAt)
        // 日付を直した記録にだけある
        && (meal.updatedAt === undefined || isDateTime(meal.updatedAt))
        && (
            meal.planId === undefined
            || meal.planId === null
            || isFilledText(meal.planId)
        )
    );
}

function isValidPlan(plan) {
    return (
        isObject(plan)
        && isFilledText(plan.id)
        && isFilledText(plan.name)
        && isDateOnly(plan.date)
        && Object.hasOwn(MEAL_TIMES, plan.time)
        && Object.values(PLAN_STATUS).includes(plan.status)
        && Array.isArray(plan.ingredients)
        && plan.ingredients.every(ingredient =>
            isObject(ingredient)
            && isFilledText(ingredient.name)
            && typeof ingredient.quantity === "string"
            && typeof ingredient.isNeeded === "boolean"
        )
        && isDateTime(plan.createdAt)
        && isDateTime(plan.updatedAt)
    );
}

function isValidCategory(value) {
    return (
        isObject(value)
        && isFilledText(value.key)
        && CATEGORIES.includes(value.category)
        && isDateTime(value.updatedAt)
    );
}

function isValidDeletion(value) {
    return (
        isObject(value)
        && isFilledText(value.id)
        && isDateTime(value.deletedAt)
    );
}

const VALIDATORS = {
    items: isValidItem,
    meals: isValidMeal,
    plans: isValidPlan,
    categories: isValidCategory,
    deletions: isValidDeletion
};

// 書き出したファイルの中身を確かめ、種類ごとの記録に分ける
function parseExport(text) {
    let data;

    try {
        data = JSON.parse(text);
    } catch (error) {
        throw new Error("ファイルを解析できませんでした。", { cause: error });
    }

    const isSupported =
        data?.format === EXPORT_FORMAT
        && Number.isInteger(data.version)
        && data.version >= 1
        && data.version <= EXPORT_VERSION;

    // 古い形式のファイルにない種類は、0件として扱う
    const records = Object.entries(STORES).map(([name, store]) => [
        name,
        store.since > data?.version ? [] : data?.[name]
    ]);

    if (
        !isSupported
        || !records.every(([name, values]) =>
            Array.isArray(values) && values.every(VALIDATORS[name])
        )
    ) {
        throw new Error("買い物メモから書き出したファイルを選んでください。");
    }

    return Object.fromEntries(records);
}

// 変わった記録の数を返す
async function applyMerge(text, restoreAt, isNotified) {
    const incoming = parseExport(text);
    const { deletions, ...recordStores } = STORES;
    const keyPaths = Object.fromEntries(
        Object.entries(recordStores).map(([name, store]) => [
            name, store.keyPath
        ])
    );

    return runTransaction("readwrite", async stores => {
        const { puts, deletes, count } = planMerge(
            keyPaths, await readAll(stores), incoming, restoreAt
        );

        for (const { storeName, value } of puts) {
            await waitFor(stores[storeName].put(value));
        }

        for (const { storeName, key } of deletes) {
            await waitFor(stores[storeName].delete(key));
        }

        return count;
    }, isNotified);
}

// 利用者が選んだ控えを読み込む
// 今ある記録は消さず、消した記録は控えから戻す
export function importData(text) {
    return applyMerge(text, new Date().toISOString(), true);
}

// フォルダのファイルを読み込む。消した記録は消えたままにする
// 自動の読み書きが自分をまた呼ばないよう、変更は知らせない
export function mergeData(text) {
    return applyMerge(text, null, false);
}
