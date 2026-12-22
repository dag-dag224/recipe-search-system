// 献立・買い物メモ・作った記録のページで共通して使う処理

import { MEAL_TIMES } from "./shoppingStorage.js";

const statusMessage = document.getElementById("status-message");
const errorMessage = document.getElementById("error-message");

// お知らせ（画面の下に出す）を消すまでの時間
const STATUS_DURATION_MS = 4000;
let statusTimer = null;

function showStatus(text) {
    clearTimeout(statusTimer);
    statusMessage.textContent = text;

    if (text !== "") {
        statusTimer = setTimeout(() => {
            statusMessage.textContent = "";
        }, STATUS_DURATION_MS);
    }
}

// 操作を実行し、結果またはエラーを表示する
export async function perform(action) {
    errorMessage.hidden = true;
    errorMessage.textContent = "";
    showStatus("");

    try {
        showStatus(await action());
    } catch (error) {
        errorMessage.textContent =
            error instanceof Error ? error.message : String(error);
        errorMessage.hidden = false;
        errorMessage.scrollIntoView({ block: "nearest" });
    }
}

// 保存データが自動で消されにくくなるよう、ブラウザーに依頼する
export function requestPersistence() {
    navigator.storage?.persist?.().catch(() => {});
}

// 日付を「2026-12-24」の形にする（端末の日付を使う）
export function toDateText(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
}

export function toDate(dateText) {
    const [year, month, day] = dateText.split("-").map(Number);
    return new Date(year, month - 1, day);
}

// 「12/24（木）」の形にする
export function formatShortDate(dateText) {
    const date = toDate(dateText);
    const weekday = "日月火水木金土"[date.getDay()];
    return `${date.getMonth() + 1}/${date.getDate()}（${weekday}）`;
}

// classNameには、見た目の種類（secondary-button など）を渡す
export function createButton(label, accessibleLabel, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-label", accessibleLabel);
    button.className = className;
    button.addEventListener("click", onClick);
    return button;
}

// 「日付を変える」ボタンと、押すと開く入力欄を作る
// labelは読み上げ用の名前。保存するとonSave({ date, time })を呼ぶ
export function createDateEditor(label, { date, time }, onSave) {
    const form = document.createElement("form");
    form.className = "date-editor";
    form.hidden = true;

    const dateInput = document.createElement("input");
    dateInput.type = "date";
    dateInput.required = true;
    dateInput.setAttribute("aria-label", `${label}：新しい日付`);

    const timeSelect = document.createElement("select");
    timeSelect.setAttribute("aria-label", `${label}：昼・夜`);
    timeSelect.append(...Object.entries(MEAL_TIMES).map(
        ([value, text]) => new Option(text, value)
    ));

    const button = createButton(
        "日付を変える",
        `${label}：日付を変える`,
        "secondary-button",
        () => setOpen(form.hidden)
    );

    // 開くたびに、今の日付から始める
    function setOpen(isOpen) {
        form.hidden = !isOpen;
        button.setAttribute("aria-expanded", String(isOpen));
        dateInput.value = date;
        timeSelect.value = time;
        (isOpen ? dateInput : button).focus();
    }

    button.setAttribute("aria-expanded", "false");

    const saveButton = document.createElement("button");
    saveButton.type = "submit";
    saveButton.textContent = "この日付にする";

    const actions = document.createElement("div");
    actions.className = "item-actions";
    actions.append(
        saveButton,
        createButton(
            "やめる",
            `${label}：日付を変えるのをやめる`,
            "secondary-button",
            () => setOpen(false)
        )
    );

    form.append(dateInput, timeSelect, actions);
    form.addEventListener("submit", event => {
        event.preventDefault();
        onSave({ date: dateInput.value, time: timeSelect.value });
    });

    return { button, form };
}
