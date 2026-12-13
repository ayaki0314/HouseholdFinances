/**
 * 金額の正規化と安全な計算。
 * "1,000" "¥1000" "1000円" "209×2" "=1000-640" "-500" などを扱う。
 * eval は使わず、+ - * / と括弧だけを解釈する。
 */

/** 入力された金額文字列を、シートに書ける形（"1000" か "=209*2"）にする */
export function normalizeAmount(raw: string): string | null {
  let s = raw.normalize("NFKC").trim();
  s = s.replace(/^=/, "");
  s = s.replace(/[¥￥円\s]/g, "").replace(/,/g, "");
  s = s.replace(/[×xX＊]/g, "*").replace(/[÷]/g, "/").replace(/[−ー–]/g, "-");
  if (s === "" || !/^[-+*/().0-9]+$/.test(s)) return null;
  const value = evaluate(s);
  if (value === null) return null;
  // 先頭のマイナスだけなら数値、それ以外の演算子を含むなら式として残す
  if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s));
  return `=${s}`;
}

/** シートに書かれた値（数値 or 式）を数値にする。空なら 0 */
export function amountValue(cell: string | number | null | undefined): number {
  if (cell === null || cell === undefined || cell === "") return 0;
  if (typeof cell === "number") return cell;
  const s = String(cell).trim().replace(/^=/, "").replace(/,/g, "");
  return evaluate(s) ?? 0;
}

export function evaluate(expr: string): number | null {
  let pos = 0;
  const src = expr.replace(/\s/g, "");

  function peek() {
    return src[pos];
  }
  function parseExpr(): number | null {
    let left = parseTerm();
    if (left === null) return null;
    while (peek() === "+" || peek() === "-") {
      const op = src[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }
  function parseTerm(): number | null {
    let left = parseFactor();
    if (left === null) return null;
    while (peek() === "*" || peek() === "/") {
      const op = src[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === "/" && right === 0) return null;
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }
  function parseFactor(): number | null {
    if (peek() === "-") {
      pos++;
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (peek() === "+") {
      pos++;
      return parseFactor();
    }
    if (peek() === "(") {
      pos++;
      const v = parseExpr();
      if (peek() !== ")") return null;
      pos++;
      return v;
    }
    const m = /^\d+(\.\d+)?/.exec(src.slice(pos));
    if (!m) return null;
    pos += m[0].length;
    return Number(m[0]);
  }

  const result = parseExpr();
  if (result === null || pos !== src.length || !Number.isFinite(result)) return null;
  return Math.round(result * 100) / 100;
}

/**
 * スプレッドシートに USER_ENTERED で書く文字列（内容・勘定科目）の安全化。
 * 「=」「+」「-」「@」で始まると数式として実行されてしまう（数式インジェクション）ので、
 * 先頭にアポストロフィを付けて文字列として保存する。
 */
export function safeText(value: string): string {
  const v = value.replace(/[\r\n]+/g, " ").trim();
  return /^[=+\-@]/.test(v) ? `'${v}` : v;
}
