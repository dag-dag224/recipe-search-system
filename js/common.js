// 献立・買い物メモ・作った記録のページで共通して使う処理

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
