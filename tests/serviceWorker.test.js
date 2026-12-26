// sw.js を、ブラウザーの代わりの部品で動かして確かめる
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code = await readFile(new URL("../sw.js", import.meta.url), "utf8");

// fetchImpl：通信の代わり、cached：保存しておいた分（なければ undefined）
function createWorker(fetchImpl, cached) {
    const handlers = {};
    const waits = [];
    const saved = [];
    const fetchOptions = [];

    vm.runInNewContext(code, {
        URL,
        self: {
            location: { origin: "https://example.test" },
            addEventListener: (name, handler) => { handlers[name] = handler; }
        },
        caches: {
            open: async () => ({
                match: async () => cached,
                put: async (request, response) => { saved.push(response); }
            })
        },
        fetch: (request, options) => {
            fetchOptions.push(options);
            return fetchImpl();
        },
        // 待ち時間は記録だけして、すぐ時間切れにする（通信の返事が先に届く順は保つ）
        setTimeout: (action, ms) => {
            waits.push(ms);
            return setTimeout(action, 5);
        },
        clearTimeout
    });

    const request = () => {
        let result;
        handlers.fetch({
            request: { method: "GET", url: "https://example.test/plan.html", mode: "navigate" },
            respondWith: value => { result = value; },
            waitUntil: () => {}
        });
        return result;
    };

    return { request, waits, saved, fetchOptions };
}

const fresh = () => ({ ok: true, name: "最新", clone: () => "写し" });
const old = { name: "保存分" };

test("すぐ返事があれば最新を出し、保存し直す", async () => {
    const worker = createWorker(async () => fresh(), old);
    assert.equal((await worker.request()).name, "最新");
    assert.equal(worker.fetchOptions[0].cache, "no-cache");
    await new Promise(resolve => setTimeout(resolve, 1));
    assert.deepEqual(worker.saved, ["写し"]);
});

test("返事が来なければ保存分を出し、次からは待たない", async () => {
    const worker = createWorker(() => new Promise(() => {}), old);
    assert.equal(await worker.request(), old);
    assert.equal(await worker.request(), old);
    assert.deepEqual(worker.waits, [3000, 0]);
});

test("通信できなければ保存分を出す", async () => {
    const worker = createWorker(async () => { throw new Error("offline"); }, old);
    assert.equal(await worker.request(), old);
});

test("保存分がなければ、遅くても返事を待つ", async () => {
    const worker = createWorker(
        () => new Promise(resolve => setTimeout(() => resolve(fresh()), 30)),
        undefined
    );
    assert.equal((await worker.request()).name, "最新");
});
