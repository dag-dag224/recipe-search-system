// 2つの記録のまとまりを、どう合わせるかを決める
// DBやファイルには触らない（計算だけなので、自動テストで確かめられる）

// 作った記録は、日付を直すまでupdatedAtがない
export function getRecordTime(record) {
    return Date.parse(record.updatedAt ?? record.createdAt);
}

// 「どの保存場所の、どの記録か」を1つの文字列にする
export function toDeletionId(storeName, key) {
    return `${storeName}/${key}`;
}

// 今のデータ（current）に、読み込んだデータ（incoming）を合わせる
// どちらも { 保存場所の名前: 記録の配列, deletions: 削除した印の配列 }
// keyPathsは { 保存場所の名前: 記録を区別する項目 }
//
// restoreAtがnull：フォルダとの自動の読み書き。どちらかで消した記録は、消えたままにする
// restoreAtが日時：利用者が選んだ控えの読み込み。消した記録も、その日時の記録として戻す
//
// 戻り値：DBに入れる記録（puts）・DBから消す記録（deletes）・変わる記録の数（count）
export function planMerge(keyPaths, current, incoming, restoreAt = null) {
    const deletions = new Map(
        current.deletions.map(value => [value.id, value])
    );
    const puts = [];
    const deletes = [];
    let count = 0;

    if (restoreAt === null) {
        for (const deletion of incoming.deletions) {
            const known = deletions.get(deletion.id);

            if (
                known
                && Date.parse(known.deletedAt) >= Date.parse(deletion.deletedAt)
            ) {
                continue;
            }

            deletions.set(deletion.id, deletion);
            puts.push({ storeName: "deletions", value: deletion });
        }
    }

    for (const [storeName, keyPath] of Object.entries(keyPaths)) {
        const currentRecords = new Map(
            current[storeName].map(value => [value[keyPath], value])
        );
        const newRecords = new Map();

        // 同じ記録が両方にあれば、新しいほうを残す
        for (const value of incoming[storeName]) {
            const key = value[keyPath];
            const known = newRecords.get(key) ?? currentRecords.get(key);

            if (!known || getRecordTime(known) < getRecordTime(value)) {
                newRecords.set(key, value);
            }
        }

        const isDeleted = (key, value) => {
            const deletion = deletions.get(toDeletionId(storeName, key));

            return deletion !== undefined
                && getRecordTime(value) <= Date.parse(deletion.deletedAt);
        };

        for (const [key, value] of newRecords) {
            if (!isDeleted(key, value)) {
                puts.push({ storeName, value });
                count++;
            } else if (restoreAt !== null) {
                // 削除より新しい記録にして、次の自動の読み書きで消えないようにする
                puts.push({
                    storeName,
                    value: { ...value, updatedAt: restoreAt }
                });
                count++;
            }
        }

        for (const [key, value] of currentRecords) {
            const isReplaced =
                newRecords.has(key) && !isDeleted(key, newRecords.get(key));

            if (!isReplaced && isDeleted(key, value)) {
                deletes.push({ storeName, key });
                count++;
            }
        }
    }

    return { puts, deletes, count };
}
