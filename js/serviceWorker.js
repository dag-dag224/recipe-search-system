// 電波がなくても使えるよう、Service Worker を登録する
// どのページから開き始めてもよいよう、すべてのページで呼ぶ
// 使えないブラウザーや file:// で開いたときは何もしない
export function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || location.protocol === "file:") {
        return;
    }

    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {
            // 登録できなくても、ネットにつながっていれば使える
        });
    });
}
