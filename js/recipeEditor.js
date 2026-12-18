import {
    exportAdditionsText,
    groupByRecipe,
    loadAdditions,
    parseImportText,
    replaceAdditions,
    saveAdditions
} from "./recipeStorage.js";

// 追加画面：レシピの追加・直す・消す・書き出し・読み込み
// recipeSearch：RecipeSearch（読み込み後のもの）
// messages：{ showStatus(text), showError(error), clear() } 画面上部の案内
// onAdded()：新しく追加して検索画面へ戻ったあとに呼ぶ
// onChanged()：追加データが変わったときに呼ぶ（検索結果の更新など）
export function setupRecipeEditor({
    recipeSearch,
    messages,
    onAdded,
    onChanged
}) {
    const addForm = document.getElementById("add-form");
    const recipeNameInput = document.getElementById("recipe-name");
    const ingredientNamesInput = document.getElementById("ingredient-names");
    const confirmButton = document.getElementById("confirm-add-button");
    const cancelEditButton = document.getElementById("cancel-edit-button");
    const editNotice = document.getElementById("edit-notice");

    const listHeading = document.getElementById("my-recipes-heading");
    const listMessage = document.getElementById("my-recipes-message");
    const list = document.getElementById("my-recipe-list");

    const exportButton = document.getElementById("export-button");
    const importButton = document.getElementById("import-button");
    const importFile = document.getElementById("import-file");

    // 直している料理名（追加のときは null）
    let editingName = null;

    // 「追加」と「直す」の切り替え
    function setEditing(recipeName) {
        editingName = recipeName;

        const editing = recipeName !== null;
        editNotice.hidden = !editing;
        editNotice.textContent = editing
            ? `「${recipeName}」を直しています。料理名や材料を変えて「変更を保存」を押してください。`
            : "";
        confirmButton.textContent = editing ? "変更を保存" : "確定";
        cancelEditButton.hidden = !editing;
    }

    // 追加したレシピの一覧を作り直す
    function renderList() {
        const recipes = groupByRecipe(loadAdditions());

        exportButton.disabled = recipes.length === 0;

        listMessage.textContent = recipes.length === 0
            ? "まだ追加したレシピはありません。"
            : `${recipes.length}品あります。`;

        list.replaceChildren(...recipes.map(createListItem));
    }

    // 料理1品分の li 要素を作る
    function createListItem({ recipeName, ingredients }) {
        const item = document.createElement("li");

        const text = document.createElement("div");
        text.className = "my-recipe-text";

        const name = document.createElement("p");
        name.className = "my-recipe-name";
        name.textContent = recipeName;

        const ingredientText = document.createElement("p");
        ingredientText.className = "my-recipe-ingredients";
        ingredientText.textContent = `材料：${ingredients.join("・")}`;

        text.append(name, ingredientText);

        const actions = document.createElement("div");
        actions.className = "my-recipe-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className = "secondary-button";
        editButton.textContent = "直す";
        editButton.setAttribute("aria-label", `「${recipeName}」を直す`);
        editButton.addEventListener("click", () => startEdit(recipeName));

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "danger-button";
        deleteButton.textContent = "消す";
        deleteButton.setAttribute("aria-label", `「${recipeName}」を消す`);
        deleteButton.addEventListener("click", () => deleteRecipe(recipeName));

        actions.append(editButton, deleteButton);
        item.append(text, actions);

        return item;
    }

    // 保存データを入れかえ、検索用の表と一覧にも反映する
    function commit(entries) {
        replaceAdditions(entries);
        recipeSearch.setAdditions(entries);
        renderList();
        onChanged();
    }

    // 直し始める：入力欄に今の内容を入れる
    function startEdit(recipeName) {
        const entries = loadAdditions().filter(
            entry => entry.recipeName === recipeName
        );

        messages.clear();
        setEditing(recipeName);
        recipeNameInput.value = recipeName;
        ingredientNamesInput.value = entries
            .map(entry => entry.ingredientName)
            .join(",");
        recipeNameInput.focus();
    }

    // やめる・保存したあとは、追加の状態に戻す
    function finishEdit() {
        setEditing(null);
        addForm.reset();
    }

    function deleteRecipe(recipeName) {
        const ok = window.confirm(
            `「${recipeName}」を消しますか？\n消したレシピは元に戻せません。`
        );

        if (!ok) {
            return;
        }

        messages.clear();

        try {
            commit(loadAdditions().filter(
                entry => entry.recipeName !== recipeName
            ));
        } catch (error) {
            messages.showError(error);
            return;
        }

        if (editingName === recipeName) {
            finishEdit();
        }

        messages.showStatus(`「${recipeName}」を消しました。`);

        // 押したボタンが消えるので、一覧の見出しへ移る
        listHeading.focus();
    }

    // 新しく追加する
    function addRecipe() {
        const recipeName = recipeNameInput.value.trim();

        // 入力内容を確認し、未登録の組み合わせを準備する
        const newEntries = recipeSearch.prepareAddition(
            recipeName,
            ingredientNamesInput.value
        );

        if (newEntries.length === 0) {
            messages.showStatus(
                "入力した食材と料理名の組み合わせは、すべて登録済みです。"
            );
            return;
        }

        // 先にブラウザーへ保存し、保存できたら検索用の表へ反映する
        saveAdditions(newEntries);
        recipeSearch.applyAdditions(newEntries);

        addForm.reset();
        renderList();
        onAdded();

        messages.showStatus(
            `「${recipeName}」を${newEntries.length}種類の食材に追加し、`
            + "このブラウザーに保存しました。"
        );
    }

    // 直した内容を保存する
    function saveEdit() {
        const { name, ingredients } = recipeSearch.parseRecipeInput(
            recipeNameInput.value,
            ingredientNamesInput.value
        );

        // 直す料理の分を除き、ほかの追加分は残す
        // 新しい名前がほかの追加料理と同じなら、その料理の材料も入れかえる
        const others = loadAdditions().filter(
            entry => entry.recipeName !== editingName
                && entry.recipeName !== name
        );

        // 元のCSVにある組み合わせは保存しなくても検索に出る
        const edited = ingredients
            .map(ingredientName => ({ ingredientName, recipeName: name }))
            .filter(entry => !recipeSearch.isBaseEntry(entry));

        commit([...others, ...edited]);

        const before = editingName;
        finishEdit();

        messages.showStatus(
            before === name
                ? `「${name}」を直しました。`
                : `「${before}」を「${name}」に直しました。`
        );
        listHeading.focus();
    }

    addForm.addEventListener("submit", event => {
        event.preventDefault();
        messages.clear();

        try {
            if (editingName === null) {
                addRecipe();
            } else {
                saveEdit();
            }
        } catch (error) {
            // 保存できなかったときは入力内容を残す
            messages.showError(error);
        }
    });

    cancelEditButton.addEventListener("click", () => {
        messages.clear();
        finishEdit();
        recipeNameInput.focus();
    });

    // 書き出す：JSONファイルとしてダウンロードさせる
    exportButton.addEventListener("click", () => {
        messages.clear();

        const entries = loadAdditions();
        const text = exportAdditionsText(entries);
        const url = URL.createObjectURL(
            new Blob([text], { type: "application/json" })
        );

        const today = new Date().toLocaleDateString("sv-SE");
        const link = document.createElement("a");
        link.href = url;
        link.download = `追加したレシピ-${today}.json`;
        link.click();

        // ダウンロードが始まってから片付ける
        setTimeout(() => URL.revokeObjectURL(url), 1000);

        messages.showStatus(
            `${groupByRecipe(entries).length}品をファイルに書き出しました。`
        );
    });

    importButton.addEventListener("click", () => {
        importFile.value = "";
        importFile.click();
    });

    // 読み込む：今あるレシピに足す（消さない）
    importFile.addEventListener("change", async () => {
        const file = importFile.files[0];

        if (!file) {
            return;
        }

        messages.clear();

        try {
            const entries = parseImportText(await file.text());

            // 検索に使えない食材名（全角カタカナでないなど）があれば、読み込まずに知らせる
            const unusable = entries.filter(
                entry => !recipeSearch.isUsableEntry(entry)
            );

            if (unusable.length > 0) {
                throw new Error(
                    "ファイルに使えない名前があるため、読み込みませんでした："
                    + unusable
                        .slice(0, 3)
                        .map(entry => `「${entry.recipeName}」の「${entry.ingredientName}」`)
                        .join("、")
                );
            }

            const current = loadAdditions();
            const known = new Set(current.map(
                entry => JSON.stringify([entry.ingredientName, entry.recipeName])
            ));

            const newEntries = entries.filter(entry =>
                !recipeSearch.isBaseEntry(entry)
                && !known.has(JSON.stringify([entry.ingredientName, entry.recipeName]))
            );

            if (newEntries.length === 0) {
                messages.showStatus("ファイルのレシピは、すべて登録済みでした。");
                return;
            }

            commit([...current, ...newEntries]);

            messages.showStatus(
                `${groupByRecipe(newEntries).length}品を読み込みました。`
            );
        } catch (error) {
            messages.showError(error);
        }
    });

    setEditing(null);
    renderList();

    return {
        // 画面を開くたびに、最新の保存データで一覧を作り直す
        refresh() {
            renderList();
        },

        // ほかの画面へ移るときは、直しかけをやめる
        reset() {
            finishEdit();
        }
    };
}
