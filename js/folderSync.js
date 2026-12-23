// PCのフォルダにあるファイルと、ブラウザー内の記録を合わせる
// 使えるのは、フォルダを扱う機能があるPC版のChrome・Edgeだけ

import { exportData, mergeData } from "./shoppingStorage.js";

export const FILE_NAME = "recipe-data.json";

// 選んだフォルダを覚えておくDB（記録とは分け、書き出しに混ざらないようにする）
const DB_NAME = "recipeWeb.folder";
const STORE_NAME = "handles";
const FOLDER_KEY = "folder";

// 複数のタブが、同時にファイルを書き換えないようにする名前
const LOCK_NAME = "recipeWeb.folder";

const PERMISSION = { mode: "readwrite" };

export function isFolderSupported() {
    return "showDirectoryPicker" in window
        && "locks" in navigator
        && !navigator.userAgentData?.mobile;
}

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);

        request.onupgradeneeded = () =>
            request.result.createObjectStore(STORE_NAME);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function useStore(mode, action) {
    const database = await openDatabase();

    try {
        return await new Promise((resolve, reject) => {
            const transaction = database.transaction(STORE_NAME, mode);
            const request = action(transaction.objectStore(STORE_NAME));

            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        database.close();
    }
}

// 前に選んだフォルダ（なければundefined）
export function loadFolder() {
    return useStore("readonly", store => store.get(FOLDER_KEY));
}

export function saveFolder(folder) {
    return useStore("readwrite", store => store.put(folder, FOLDER_KEY));
}

export function forgetFolder() {
    return useStore("readwrite", store => store.delete(FOLDER_KEY));
}

// フォルダを選んでもらう。やめた場合はnullを返す
export async function pickFolder() {
    try {
        return await window.showDirectoryPicker({
            id: "recipe-web",
            startIn: "documents",
            ...PERMISSION
        });
    } catch (error) {
        if (error.name === "AbortError") {
            return null;
        }

        throw error;
    }
}

export async function hasPermission(folder) {
    return await folder.queryPermission(PERMISSION) === "granted";
}

// ボタンを押したときにだけ呼べる（ブラウザーの決まり）
export async function askPermission(folder) {
    return await folder.requestPermission(PERMISSION) === "granted";
}

// 書き出した日時を除いた中身（読めなければnull）
function getContent(text) {
    try {
        return JSON.stringify({ ...JSON.parse(text), exportedAt: null });
    } catch {
        return null;
    }
}

async function readText(folder) {
    try {
        const handle = await folder.getFileHandle(FILE_NAME);
        return await (await handle.getFile()).text();
    } catch (error) {
        // ファイルがまだない場合
        if (error.name === "NotFoundError") {
            return "";
        }

        throw error;
    }
}

// ファイルを読んで今の記録に合わせ、違いがあれば書き戻す
// 読めないファイルは、上書きせずにErrorにする
// 戻り値：ファイルから取り込んで変わった記録の数
export async function syncFile(folder, storage = { exportData, mergeData }) {
    const oldText = await readText(folder);
    let count = 0;

    if (oldText.trim() !== "") {
        try {
            count = await storage.mergeData(oldText);
        } catch (error) {
            throw new Error(
                `フォルダの「${FILE_NAME}」を読み込めませんでした。`
                + "ファイルは上書きしていません。",
                { cause: error }
            );
        }
    }

    const newText = await storage.exportData();

    if (getContent(oldText) !== getContent(newText)) {
        const handle = await folder.getFileHandle(FILE_NAME, { create: true });
        // 書き終えて閉じるまで、元のファイルは変わらない
        const writable = await handle.createWritable();
        await writable.write(newText);
        await writable.close();
    }

    return count;
}

export function syncFolder(folder) {
    return navigator.locks.request(LOCK_NAME, () => syncFile(folder));
}
