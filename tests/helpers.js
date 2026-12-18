// テストで使う共通の道具（ブラウザーの fetch と localStorage の代わり）
import { readFile } from "node:fs/promises";

// file:// のURLを読む fetch の代わり。text を渡すとその文字列を返す
export function installFetch(text = null, status = 200) {
    globalThis.fetch = async url => ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => text ?? await readFile(new URL(url), "utf8")
    });
}

// メモリーに保存する localStorage の代わり
export function installLocalStorage(initial = {}) {
    const data = new Map(Object.entries(initial));
    globalThis.localStorage = {
        getItem: key => data.has(key) ? data.get(key) : null,
        setItem: (key, value) => data.set(key, String(value)),
        removeItem: key => data.delete(key),
        clear: () => data.clear()
    };
    return data;
}
