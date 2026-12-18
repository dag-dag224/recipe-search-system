// CLAUDE.md の決まりのうち、機械で確かめられるもの
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const jsFiles = (await readdir(new URL("js/", root))).filter(name => name.endsWith(".js"));

test("main.js 以外のJSファイルは、すべて index.html の modulepreload に書いてある", async () => {
    const html = await readFile(new URL("index.html", root), "utf8");
    const preloaded = [...html.matchAll(/rel="modulepreload"\s+href="\.\/js\/([^"]+)"/g)]
        .map(match => match[1])
        .sort();
    const expected = jsFiles.filter(name => name !== "main.js").sort();
    assert.deepEqual(preloaded, expected);
});

test("画面に文字を入れるときに innerHTML を使っていない", async () => {
    for (const name of jsFiles) {
        const code = await readFile(new URL(`js/${name}`, root), "utf8");
        assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML/.test(code), name);
    }
});

test("CSVの preload の場所が、実際に読むCSVと同じ", async () => {
    const html = await readFile(new URL("index.html", root), "utf8");
    const code = await readFile(new URL("js/recipeData.js", root), "utf8");
    const dataFiles = (await readdir(new URL("data/", root))).filter(name => name.endsWith(".csv"));

    for (const name of dataFiles) {
        assert.match(
            html,
            new RegExp(`rel="preload"\\s+href="\\./data/${name.replace(".", "\\.")}"\\s+as="fetch"\\s+crossorigin`),
            `index.html に ${name} の preload がない`
        );
        assert.ok(code.includes(`"${name}"`), `recipeData.js が ${name} を読んでいない`);
    }
});

test("Service Worker が、画面に要るファイルを全部保存する", async () => {
    const sw = await readFile(new URL("sw.js", root), "utf8");
    const listed = new Set([...sw.matchAll(/"\.\/([^"]*)"/g)].map(match => match[1]));
    const dataFiles = (await readdir(new URL("data/", root))).filter(name => name.endsWith(".csv"));
    const iconFiles = (await readdir(new URL("icons/", root)));
    const required = [
        "", "index.html", "manifest.webmanifest", "css/style.css",
        ...jsFiles.map(name => `js/${name}`),
        ...dataFiles.map(name => `data/${name}`),
        ...iconFiles.map(name => `icons/${name}`)
    ];
    for (const path of required) {
        assert.ok(listed.has(path), `sw.js の APP_FILES に ./${path} がない`);
    }
});

test("manifest のアイコンが実在する", async () => {
    const manifest = JSON.parse(await readFile(new URL("manifest.webmanifest", root), "utf8"));
    assert.equal(manifest.start_url, "./");
    for (const icon of manifest.icons) {
        await readFile(new URL(icon.src, root));
    }
});
