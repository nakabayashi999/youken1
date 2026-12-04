export type FieldType =
  | "string"
  | "number-discrete"
  | "number-continuous"
  | "date"
  | "time"
  | "boolean";

export type FieldDefinition = {
  name: string;
  category: string;
  type: FieldType;
  yNumeric?: boolean;
};

export const fieldCategories = [
  "日時系",
  "店舗系",
  "顧客系",
  "注文系",
  "売上系",
  "その他",
] as const;

export const fields: FieldDefinition[] = [
  { name: "来店日", category: "日時系", type: "date" },
  { name: "来店時間", category: "日時系", type: "time" },
  { name: "曜日", category: "日時系", type: "string" },
  { name: "店舗", category: "店舗系", type: "string" },
  { name: "テーブル番号", category: "店舗系", type: "number-discrete" },
  { name: "席エリア", category: "店舗系", type: "string" },
  { name: "性別", category: "顧客系", type: "string" },
  { name: "年齢", category: "顧客系", type: "number-discrete", yNumeric: true },
  { name: "年代", category: "顧客系", type: "string" },
  { name: "会員", category: "顧客系", type: "boolean" },
  { name: "リピーター", category: "顧客系", type: "boolean" },
  { name: "来店人数", category: "注文系", type: "number-discrete", yNumeric: true },
  { name: "注文品数", category: "注文系", type: "number-discrete", yNumeric: true },
  { name: "メインカテゴリ", category: "注文系", type: "string" },
  { name: "サブカテゴリ", category: "注文系", type: "string" },
  { name: "プロモーション", category: "売上系", type: "string" },
  { name: "割引率", category: "売上系", type: "number-discrete", yNumeric: true },
  { name: "売上合計", category: "売上系", type: "number-continuous", yNumeric: true },
  { name: "税額", category: "売上系", type: "number-continuous", yNumeric: true },
  { name: "割引額", category: "売上系", type: "number-continuous", yNumeric: true },
  { name: "実売上", category: "売上系", type: "number-continuous", yNumeric: true },
  { name: "原価", category: "売上系", type: "number-continuous", yNumeric: true },
  { name: "利益", category: "売上系", type: "number-continuous", yNumeric: true },
  { name: "チップ率", category: "売上系", type: "number-discrete", yNumeric: true },
  { name: "祝日か", category: "その他", type: "boolean" },
  { name: "天気", category: "その他", type: "string" },
  { name: "予約有無", category: "その他", type: "boolean" },
  { name: "支払方法", category: "その他", type: "string" },
  { name: "滞在時間(分)", category: "その他", type: "number-continuous", yNumeric: true },
];

export const fieldByName = new Map(fields.map((field) => [field.name, field]));

export function normalizeHeader(header: string) {
  return header.normalize("NFKC").trim();
}

export function displayType(type: FieldType) {
  if (type === "date") return "日付";
  if (type === "time") return "時刻";
  if (type.startsWith("number")) return "数値";
  if (type === "boolean") return "はい／いいえ";
  return "文字";
}
