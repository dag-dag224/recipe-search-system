import { test } from "node:test";
import assert from "node:assert/strict";
import { planMerge } from "../js/dataMerge.js";

const KEY_PATHS = { plans: "id" };
const T1 = "2026-12-01T00:00:00.000Z";
const T2 = "2026-12-02T00:00:00.000Z";
const T3 = "2026-12-03T00:00:00.000Z";
const NOW = "2026-12-09T00:00:00.000Z";

const plan = (id, updatedAt) => ({ id, createdAt: T1, updatedAt });
const data = (plans, deletions = []) => ({ plans, deletions });
const deletion = (id, deletedAt) => ({ id: `plans/${id}`, deletedAt });
const merge = (current, incoming, restoreAt) =>
    planMerge(KEY_PATHS, current, incoming, restoreAt);

test("同じ記録は新しいほうを残す", () => {
    const newer = plan("a", T2);
    assert.deepEqual(merge(data([plan("a", T1)]), data([newer])).puts,
        [{ storeName: "plans", value: newer }]);
    assert.equal(merge(data([newer]), data([plan("a", T1)])).count, 0);
    assert.equal(merge(data([newer]), data([newer])).count, 0);
});

test("updatedAtがない記録は、作成日時で比べる", () => {
    const old = { id: "a", createdAt: T1 };
    assert.equal(merge(data([old]), data([plan("a", T2)])).count, 1);
    assert.equal(merge(data([plan("a", T2)]), data([old])).count, 0);
});

test("ここで消した記録は、古いファイルから戻らない", () => {
    const result = merge(data([], [deletion("a", T2)]), data([plan("a", T1)]));
    assert.deepEqual(result, { puts: [], deletes: [], count: 0 });
});

test("ファイル側で消した記録は、ここでも消す", () => {
    const mark = deletion("a", T2);
    assert.deepEqual(merge(data([plan("a", T1)]), data([], [mark])), {
        puts: [{ storeName: "deletions", value: mark }],
        deletes: [{ storeName: "plans", key: "a" }],
        count: 1
    });
});

test("消したあとに直した記録は残す", () => {
    const mark = deletion("a", T2);
    assert.deepEqual(merge(data([plan("a", T3)]), data([], [mark])).deletes, []);
    const result = merge(data([plan("a", T1)], [mark]), data([plan("a", T3)]));
    assert.deepEqual(result.deletes, []);
    assert.equal(result.puts.length, 1);
});

test("手で読み込んだ控えからは消した記録も戻り、次の自動の読み書きで消えない", () => {
    const mark = deletion("a", T2);
    const { puts } = merge(data([], [mark]), data([plan("a", T1)]), NOW);
    assert.equal(puts[0].value.updatedAt, NOW);
    const next = merge(data([puts[0].value], [mark]), data([], [mark]));
    assert.equal(next.count, 0);
});

test("手で読み込んだ控えの削除の印では、今ある記録を消さない", () => {
    const result = merge(data([plan("a", T1)]), data([], [deletion("a", T2)]), NOW);
    assert.deepEqual(result, { puts: [], deletes: [], count: 0 });
});
