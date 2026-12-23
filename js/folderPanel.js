// フォルダへの自動保存の、設定欄とお知らせ
// 献立・買い物メモ・作った記録のどのページでも、開いたときと記録を変えたときに読み書きする

import { createButton, perform } from "./common.js";
import {
    FILE_NAME,
    askPermission,
    forgetFolder,
    hasPermission,
    isFolderSupported,
    loadFolder,
    pickFolder,
    saveFolder,
    syncFolder
} from "./folderSync.js";
import { onDataChanged } from "./shoppingStorage.js";

// 設定欄は買い物メモのページにだけある
const settings = document.getElementById("folder-settings");
const settingsStatus = document.getElementById("folder-status");
const chooseButton = document.getElementById("folder-choose");
const stopButton = document.getElementById("folder-stop");

const notice = document.createElement("div");
notice.id = "folder-notice";
notice.setAttribute("role", "status");
document.getElementById("error-message").after(notice);

let folder = null;
let isAllowed = false;
let isSyncing = false;
let needsSync = false;
let renderPage = async () => {};

function showNotice(text, action = null) {
    notice.replaceChildren();

    if (text === "") {
        return;
    }

    const message = document.createElement("p");
    message.textContent = text;
    notice.append(message, ...(action ? [action] : []));
}

function renderSettings(text) {
    if (!settings) {
        return;
    }

    settingsStatus.textContent = text;
    chooseButton.textContent =
        folder ? "別のフォルダにする" : "保存フォルダを選ぶ";
    stopButton.hidden = folder === null;
}

function showSaved() {
    const time = new Date().toLocaleTimeString("ja-JP", {
        hour: "2-digit",
        minute: "2-digit"
    });

    showNotice("");
    renderSettings(
        `「${folder.name}」フォルダの ${FILE_NAME} に自動で保存しています。`
        + `（${time} に確認）`
    );
}

function showOff() {
    showNotice("");
    renderSettings("まだフォルダを選んでいません。");
}

function showPaused() {
    const text = `「${folder.name}」フォルダへの自動保存が止まっています。`;

    showNotice(
        text + "ブラウザーの許可が必要です。",
        createButton("自動保存を再開", "フォルダへの自動保存を再開", "", resume)
    );
    renderSettings(text);
}

function showFailure(error) {
    const isMissing = error.name === "NotFoundError";
    const text = isMissing
        ? `「${folder.name}」フォルダが見つかりません。`
        : error.message;
    const link = document.createElement("a");

    link.href = "./shopping.html#folder-settings";
    link.textContent = "保存フォルダの設定を開く";

    showNotice(
        `フォルダに自動保存できませんでした。${text}`
        + "記録はブラウザーには残っています。",
        link
    );
    renderSettings(`自動保存できませんでした。${text}`);
}

// 読み書きの途中で記録が変わったら、終わってからもう一度行う
async function sync() {
    if (!folder || !isAllowed) {
        return;
    }

    if (isSyncing) {
        needsSync = true;
        return;
    }

    isSyncing = true;

    try {
        do {
            needsSync = false;

            if (await syncFolder(folder) > 0) {
                await renderPage();
            }
        } while (needsSync && folder);

        if (folder) {
            showSaved();
        }
    } catch (error) {
        if (error.name === "NotAllowedError") {
            isAllowed = false;
            showPaused();
        } else if (folder) {
            showFailure(error);
        }
    } finally {
        isSyncing = false;
    }
}

function resume() {
    return perform(async () => {
        isAllowed = await askPermission(folder);

        if (!isAllowed) {
            return "許可されなかったので、自動保存は止まったままです。";
        }

        await sync();
        return "";
    });
}

function choose() {
    return perform(async () => {
        const picked = await pickFolder();

        if (!picked) {
            return "";
        }

        // 読み書きできると分かってから、フォルダを覚える
        const count = await syncFolder(picked);
        await saveFolder(picked);
        folder = picked;
        isAllowed = true;
        await renderPage();
        showSaved();

        return count > 0
            ? `フォルダから${count}件の記録を読み込みました。`
            : `「${picked.name}」フォルダに保存しました。`;
    });
}

function stop() {
    return perform(async () => {
        await forgetFolder();
        folder = null;
        isAllowed = false;
        showOff();
        return "自動保存をやめました。フォルダのファイルは残っています。";
    });
}

// renderは、取り込んだ記録を画面に出し直す処理
export async function startFolderSync(render) {
    if (!isFolderSupported()) {
        return;
    }

    renderPage = render;
    onDataChanged(sync);

    if (settings) {
        settings.hidden = false;
        chooseButton.addEventListener("click", choose);
        stopButton.addEventListener("click", stop);
    }

    showOff();

    try {
        folder = await loadFolder() ?? null;
        isAllowed = folder !== null && await hasPermission(folder);
    } catch {
        // 覚えたフォルダを読めなければ、選んでいないものとして扱う
        folder = null;
    }

    if (folder && !isAllowed) {
        showPaused();
    }

    await sync();
}
