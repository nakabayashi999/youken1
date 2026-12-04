let rows = [];
let headers = [];
let headerIndexes = {};

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === "parse") {
    try {
      await parseFile(message.file, message.fields, message.maxRows, message.maxFileSizeMB);
    } catch (error) {
      self.postMessage({
        type: "error",
        stage: "parse",
        message: error instanceof Error ? error.message : "CSVを読み込めませんでした。",
      });
    }
  } else if (message.type === "analyze") {
    try {
      self.postMessage({ type: "result", result: analyze(message.config, message.fieldTypes) });
    } catch (error) {
      self.postMessage({
        type: "error",
        stage: "analyze",
        message: error instanceof Error ? error.message : "分析に失敗しました。",
      });
    }
  }
};

async function parseFile(file, knownFields, maxRows, maxFileSizeMB) {
  rows = [];
  headers = [];
  headerIndexes = {};
  if (!file.name.toLowerCase().endsWith(".csv")) {
    throw new Error("CSVファイル（.csv）を選択してください。");
  }
  if (file.size > maxFileSizeMB * 1024 * 1024) {
    throw new Error(`ファイルが大きすぎます（上限：${maxFileSizeMB}MB）。CSVを分割して再度お試しください。`);
  }

  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  const chunkSize = 1024 * 1024;
  try {
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const buffer = await file.slice(offset, offset + chunkSize).arrayBuffer();
      text += decoder.decode(buffer, { stream: offset + chunkSize < file.size });
      self.postMessage({
        type: "progress",
        percent: Math.min(95, Math.round(((offset + chunkSize) / file.size) * 90)),
      });
    }
    text += decoder.decode();
  } catch {
    throw new Error("文字を正しく読み取れませんでした。UTF-8形式で保存し直してください。");
  }

  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const records = parseCsv(text);
  if (records.length === 0) throw new Error("読み取れるデータがありませんでした。サンプルCSVをお試しください。");

  const sourceHeaders = records.shift().map((header) => header.normalize("NFKC").trim());
  if (new Set(sourceHeaders).size !== sourceHeaders.length) {
    throw new Error("同じ名前の列が複数あります。列名を修正して再度お試しください。");
  }
  const known = new Set(knownFields);
  headers = sourceHeaders.filter((header) => known.has(header));
  if (headers.length === 0) {
    throw new Error("想定している形式のCSVではありません。サンプルCSVをダウンロードしてご確認ください。");
  }
  sourceHeaders.forEach((header, index) => {
    if (known.has(header)) headerIndexes[header] = index;
  });

  let excluded = 0;
  const previewRows = [];
  for (const record of records) {
    if (record.length === 1 && record[0].trim() === "") continue;
    if (record.length !== sourceHeaders.length) {
      excluded += 1;
      continue;
    }
    rows.push(record);
    if (previewRows.length < 20) previewRows.push(record);
    if (rows.length > maxRows) {
      rows = [];
      throw new Error(`データが${maxRows.toLocaleString("ja-JP")}行を超えています。CSVを分割して再度お試しください。`);
    }
  }
  if (rows.length === 0) throw new Error("読み取れるデータがありませんでした。サンプルCSVをお試しください。");

  const missing = {};
  for (const field of headers) {
    const index = headerIndexes[field];
    let count = 0;
    for (const record of rows) {
      if (parseValue(record[index], fieldType(field)) === null) count += 1;
    }
    missing[field] = count;
  }
  self.postMessage({
    type: "loaded",
    headers: sourceHeaders,
    availableFields: headers,
    previewRows,
    rowCount: rows.length,
    excluded,
    missing,
  });
}

function parseCsv(text) {
  const records = [];
  let record = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        value += char;
      }
    } else if (char === '"' && value.length === 0) {
      quoted = true;
    } else if (char === ",") {
      record.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      record.push(value);
      value = "";
      if (record.some((cell) => cell.trim() !== "")) records.push(record);
      record = [];
      if (char === "\r" && text[i + 1] === "\n") i += 1;
    } else {
      value += char;
    }
  }
  if (value.length > 0 || record.length > 0) {
    record.push(value);
    if (record.some((cell) => cell.trim() !== "")) records.push(record);
  }
  if (quoted) throw new Error("CSVの引用符が正しく閉じられていません。内容を確認してください。");
  return records;
}

function fieldType(name) {
  if (name === "来店日") return "date";
  if (name === "来店時間") return "time";
  if (["会員", "リピーター", "祝日か", "予約有無"].includes(name)) return "boolean";
  if (["テーブル番号", "年齢", "来店人数", "注文品数", "割引率", "チップ率"].includes(name)) return "number-discrete";
  if (["売上合計", "税額", "割引額", "実売上", "原価", "利益", "滞在時間(分)"].includes(name)) return "number-continuous";
  return "string";
}

function parseValue(raw, type) {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (type.startsWith("number")) {
    const normalized = value.normalize("NFKC").replace(/,/g, "");
    if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
  }
  if (type === "boolean") {
    if (/^(true|1)$/i.test(value)) return "はい";
    if (/^(false|0)$/i.test(value)) return "いいえ";
    return null;
  }
  if (type === "date") {
    const normalized = value.replace(/\//g, "-");
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(normalized);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    if (date.getFullYear() !== Number(match[1]) || date.getMonth() !== Number(match[2]) - 1 || date.getDate() !== Number(match[3])) return null;
    return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  }
  if (type === "time") {
    const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value);
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) return null;
    return `${match[1].padStart(2, "0")}:${match[2]}`;
  }
  return value;
}

function analyze(config, fieldTypes) {
  const xType = fieldTypes[config.xField];
  const yType = fieldTypes[config.yField];
  const xIndex = headerIndexes[config.xField];
  const yIndex = config.yField === "__rows__" ? -1 : headerIndexes[config.yField];
  if (xIndex === undefined) throw new Error("選択したX軸のデータがありません。別の項目を選んでください。");

  const values = rows.map((row) => parseValue(row[xIndex], xType));
  const usableX = values.filter((value) => value !== null);
  if (usableX.length === 0) throw new Error("選択したX軸の項目にデータがありません。別の項目を選んでください。");
  const groups = new Map();
  let excludedX = 0;
  let bins = null;
  const isContinuous = xType === "number-continuous";
  if (isContinuous) {
    const numbers = usableX.filter((value) => typeof value === "number");
    const min = numbers.reduce((smallest, number) => Math.min(smallest, number), Infinity);
    const max = numbers.reduce((largest, number) => Math.max(largest, number), -Infinity);
    if (min === max) {
      bins = [{ label: formatNumber(min), key: min, min, max, last: true }];
    } else {
      const count = Number(config.binCount) || 10;
      const rawWidth = (max - min) / count;
      const power = Math.pow(10, Math.floor(Math.log10(rawWidth)));
      const scale = rawWidth / power;
      const nice = scale <= 1 ? 1 : scale <= 2 ? 2 : scale <= 5 ? 5 : 10;
      const width = nice * power;
      const start = Math.floor(min / width) * width;
      const binCount = Math.min(100, Math.ceil((max - start) / width));
      bins = Array.from({ length: binCount }, (_, index) => {
        const low = start + index * width;
        const high = low + width;
        return {
          label: `${formatNumber(low)}以上 ${formatNumber(high)}未満`,
          key: low,
          min: low,
          max: high,
          last: index === binCount - 1,
        };
      });
    }
    for (const bin of bins) {
      groups.set(String(bin.key), createGroup(bin.label, bin.min + (bin.max - bin.min) / 2));
    }
  }

  const dateUnit = config.dateUnit || "day";
  for (let index = 0; index < rows.length; index += 1) {
    const xValue = values[index];
    if (xValue === null) {
      excludedX += 1;
      continue;
    }
    let key;
    let label;
    if (isContinuous) {
      const bin = bins.find((item) => xValue >= item.min && (xValue < item.max || (item.last && xValue <= item.max)));
      if (!bin) continue;
      key = String(bin.key);
      label = bin.label;
    } else if (xType === "date") {
      const date = new Date(`${xValue}T00:00:00`);
      if (dateUnit === "month") {
        label = String(xValue).slice(0, 7);
        key = label;
      } else if (dateUnit === "week") {
        const monday = new Date(date);
        monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
        label = `${formatDate(monday)}週`;
        key = monday.getTime();
      } else {
        label = xValue;
        key = date.getTime();
      }
    } else if (xType === "time") {
      const hour = Number(String(xValue).slice(0, 2));
      label = `${String(hour).padStart(2, "0")}:00〜${String(hour).padStart(2, "0")}:59`;
      key = hour;
    } else {
      label = String(xValue);
      key = xType.startsWith("number") ? Number(xValue) : label;
    }
    const id = String(key);
    if (!groups.has(id)) groups.set(id, createGroup(label, key));
    const group = groups.get(id);
    if (config.yField === "__rows__") {
      group.count += 1;
      group.sum += 1;
    } else {
      const yValue = parseValue(rows[index][yIndex], yType);
      if (yValue === null) continue;
      group.count += 1;
      if (typeof yValue === "number") {
        group.sum += yValue;
        group.max = Math.max(group.max, yValue);
        group.min = Math.min(group.min, yValue);
      } else {
        group.sum += 1;
      }
    }
  }

  let result = Array.from(groups.values()).map((group) => ({
    label: group.label,
    key: group.key,
    count: group.count,
    value: resolveValue(group, config.aggregate, config.yField === "__rows__" || config.aggregate === "count"),
    sum: group.sum,
    min: group.min,
    max: group.max,
  }));
  result.sort((a, b) => compareGroup(a.key, b.key));
  let groupedNotice = false;
  const maxGroups = Math.max(2, Math.floor(Number(config.maxGroups) || 1000));
  if (result.length > maxGroups) {
    const rest = result.slice(maxGroups - 1);
    const count = rest.reduce((total, item) => total + item.count, 0);
    const sum = rest.reduce((total, item) => total + item.sum, 0);
    const validGroups = rest.filter((item) => item.count > 0);
    let value = count;
    if (config.yField !== "__rows__" && config.aggregate === "sum") value = sum;
    if (config.aggregate === "average") value = count ? sum / count : 0;
    if (config.aggregate === "max") {
      value = validGroups.reduce((largest, item) => Math.max(largest, item.max), -Infinity);
      if (!validGroups.length) value = 0;
    }
    if (config.aggregate === "min") {
      value = validGroups.reduce((smallest, item) => Math.min(smallest, item.min), Infinity);
      if (!validGroups.length) value = 0;
    }
    result = result.slice(0, maxGroups - 1);
    result.push({
      label: "その他",
      key: "その他",
      count,
      value,
      sum,
      min: validGroups.reduce((smallest, item) => Math.min(smallest, item.min), Infinity),
      max: validGroups.reduce((largest, item) => Math.max(largest, item.max), -Infinity),
    });
    groupedNotice = true;
  }
  return {
    rows: result.map(({ label, key, count, value }) => ({ label, key, count, value })),
    excludedX,
    groupedNotice,
    displayLimit: maxGroups - 1,
  };
}

function createGroup(label, key) {
  return { label, key, count: 0, sum: 0, min: Infinity, max: -Infinity };
}

function resolveValue(group, aggregate, countOnly) {
  if (countOnly) return group.count;
  if (aggregate === "sum") return group.sum;
  if (aggregate === "average") return group.count ? group.sum / group.count : 0;
  if (aggregate === "max") return group.count ? group.max : 0;
  if (aggregate === "min") return group.count ? group.min : 0;
  return group.count;
}

function compareGroup(a, b) {
  if (typeof a === "number" && typeof b === "number") return a - b;
  const weekdays = ["月", "火", "水", "木", "金", "土", "日"];
  if (weekdays.includes(String(a)) && weekdays.includes(String(b))) {
    return weekdays.indexOf(String(a)) - weekdays.indexOf(String(b));
  }
  if (["はい", "いいえ"].includes(String(a)) && ["はい", "いいえ"].includes(String(b))) {
    return String(a) === "はい" ? -1 : 1;
  }
  return String(a).localeCompare(String(b), "ja", { numeric: true });
}

function formatNumber(number) {
  return new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 2 }).format(number);
}

function formatDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
