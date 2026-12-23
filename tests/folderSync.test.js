import { test } from "node:test";
import assert from "node:assert/strict";
import { FILE_NAME, syncFile } from "../js/folderSync.js";

// 選んだフォルダの代わり
function createFolder(text = null) {
    const folder = { text, writes: 0 };
    folder.getFileHandle = async (name, options) => {
        assert.equal(name, FILE_NAME);
        if (folder.text === null && !options?.create) {
            throw new DOMException("", "NotFoundError");
        }
        return {
            getFile: async () => ({ text: async () => folder.text }),
            createWritable: async () => ({
                write: async value => { folder.text = value; folder.writes++; },
                close: async () => {}
            })
        };
    };
    return folder;
}

const createStorage = (value, mergeData = async () => 0) => ({
    mergeData,
    exportData: async () => JSON.stringify({ exportedAt: String(Math.random()), value })
});

test("ファイルがなければ作る", async () => {
    const folder = createFolder();
    assert.equal(await syncFile(folder, createStorage(1)), 0);
    assert.equal(JSON.parse(folder.text).value, 1);
});

test("書き出した日時しか違わなければ書かない", async () => {
    const folder = createFolder(JSON.stringify({ exportedAt: "x", value: 1 }));
    await syncFile(folder, createStorage(1));
    assert.equal(folder.writes, 0);
    await syncFile(folder, createStorage(2));
    assert.equal(folder.writes, 1);
});

test("読めないファイルは上書きしない", async () => {
    const folder = createFolder("壊れた中身");
    const storage = createStorage(1, async () => { throw new Error("x"); });
    await assert.rejects(syncFile(folder, storage), /上書きしていません/);
    assert.equal(folder.text, "壊れた中身");
});
