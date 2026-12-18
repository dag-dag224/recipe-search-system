// 食材名・料理名として受け付ける形の決まり
// 検索・追加・保存データの確認がすべてここを使い、判定がずれないようにする

// 食材名として受け付ける形（全角カタカナと長音記号のみ）
// 検索と追加で同じ判定を使い、検索できない食材名が登録されないようにする
export function isKatakanaName(text) {
    return /^[ァ-ヶー]+$/.test(text);
}

// 料理名・材料名に入れられない文字（半角カンマ・改行）を含むか
// CSV（「食材名,料理名」の2列）と保存データの形を壊さないため
export function hasForbiddenChars(text) {
    return /[,\r\n]/.test(text);
}

// ひらがなをカタカナに直す（ぁ〜ゖ → ァ〜ヶ）。それ以外の文字はそのまま
export function toKatakana(text) {
    return text.replace(/[ぁ-ゖ]/g, char =>
        String.fromCharCode(char.charCodeAt(0) + 0x60)
    );
}

// 打った名前を、食材名と比べられる形にそろえる
// 半角カナ・全角英数を NFKC でそろえ（ｷｬﾍﾞﾂ → キャベツ）、前後の空白を除き、ひらがなをカタカナにする
export function normalizeName(text) {
    return toKatakana(text.normalize("NFKC").trim());
}
