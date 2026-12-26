import { test } from "node:test";
import assert from "node:assert/strict";
import { toCookedPlan } from "../js/shoppingStorage.js";

test("献立と違う日に作ったら、献立の日付と昼・夜も作ったときに合わせる", () => {
    const plan = {
        id: "a", name: "豚汁", date: "2026-12-28", time: "dinner",
        status: "planned", ingredients: [], createdAt: "x", updatedAt: "x"
    };
    const result = toCookedPlan(plan, { cookedOn: "2026-12-29", time: "lunch" }, "y");

    assert.deepEqual(result, {
        ...plan, date: "2026-12-29", time: "lunch", status: "cooked", updatedAt: "y"
    });
    assert.equal(plan.status, "planned", "元の献立は書きかえない");
});
