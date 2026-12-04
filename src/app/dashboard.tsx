"use client";

import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import {
  displayType,
  fieldByName,
  fieldCategories,
  fields,
} from "@/lib/fields";

type DataSet = {
  headers: string[];
  availableFields: string[];
  previewRows: string[][];
  rowCount: number;
  excluded: number;
  missing: Record<string, number>;
};

type AnalysisRow = {
  label: string;
  key: string | number;
  count: number;
  value: number;
};

type AnalysisResult = {
  rows: AnalysisRow[];
  excludedX: number;
  groupedNotice: boolean;
  displayLimit?: number;
};

type AnalysisConfig = {
  xField: string;
  yField: string;
  aggregate: string;
  dateUnit: string;
  binCount: string;
};

type WorkerMessage = {
  type: "progress" | "loaded" | "result" | "error";
  stage?: "parse" | "analyze";
  percent?: number;
  message?: string;
  result?: AnalysisResult;
} & Partial<DataSet>;

const aggregateOptions = [
  { value: "count", label: "件数" },
  { value: "sum", label: "合計" },
  { value: "average", label: "平均" },
  { value: "max", label: "最大" },
  { value: "min", label: "最小" },
];

const numberFormat = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });
const MAX_ROWS = Number(process.env.NEXT_PUBLIC_MAX_ROWS || 100000);
const MAX_FILE_SIZE_MB = Number(process.env.NEXT_PUBLIC_MAX_FILE_SIZE_MB || 50);
const PREVIEW_ROWS = Number(process.env.NEXT_PUBLIC_PREVIEW_ROWS || 20);
const MAX_GROUPS = Number(process.env.NEXT_PUBLIC_MAX_GROUPS || 1000);
const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || "飲食店来店データ クロス分析ツール";

export default function Home() {
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const analysisConfigRef = useRef<AnalysisConfig | null>(null);
  const [data, setData] = useState<DataSet | null>(null);
  const [filename, setFilename] = useState("");
  const [status, setStatus] = useState<"idle" | "parsing" | "loaded" | "analyzing">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"preview" | "fields">("preview");
  const [xField, setXField] = useState("");
  const [yField, setYField] = useState("__rows__");
  const [aggregate, setAggregate] = useState("count");
  const [dateUnit, setDateUnit] = useState("day");
  const [binCount, setBinCount] = useState("10");
  const [chartType, setChartType] = useState<"bar" | "line" | "scatter">("bar");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [resultConfig, setResultConfig] = useState<AnalysisConfig | null>(null);
  const [sorted, setSorted] = useState<{ key: "label" | "value" | "count"; direction: "asc" | "desc" } | null>(null);
  const [sortChart, setSortChart] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const availableFields = useMemo(
    () => fields.filter((field) => data?.availableFields.includes(field.name)),
    [data],
  );
  const xOptions = availableFields;
  const yOptions = availableFields.filter((field) => field.name !== xField);
  const selectedX = fieldByName.get(xField);
  const selectedY = fieldByName.get(yField);
  const canAggregate = Boolean(selectedY?.yNumeric);
  const resultXField = resultConfig?.xField ?? xField;
  const resultYField = resultConfig?.yField ?? yField;
  const resultAggregate = resultConfig?.aggregate ?? aggregate;
  const resultX = fieldByName.get(resultXField);
  const resultY = fieldByName.get(resultYField);
  const scatterEnabled = Boolean(
    resultX &&
      resultX.type.startsWith("number") &&
      (resultYField === "__rows__" || resultY?.yNumeric),
  );
  const resultIsStale = Boolean(
    resultConfig &&
      (resultConfig.xField !== xField ||
        resultConfig.yField !== yField ||
        resultConfig.aggregate !== aggregate ||
        resultConfig.dateUnit !== dateUnit ||
        resultConfig.binCount !== binCount),
  );
  const visibleResultRows = useMemo(() => {
    const resultRows = result?.rows ?? [];
    if (!sorted) return resultRows;
    return [...resultRows].sort((a, b) => {
      let comparison = 0;
      if (sorted.key === "label") {
        comparison = String(a.label).localeCompare(String(b.label), "ja", { numeric: true });
      } else {
        comparison = a[sorted.key] - b[sorted.key];
      }
      return sorted.direction === "asc" ? comparison : -comparison;
    });
  }, [result, sorted]);

  function resetWorker() {
    workerRef.current?.terminate();
    workerRef.current = null;
  }

  function chooseFile(file?: File) {
    if (!file) return;
    resetWorker();
    setError("");
    setNotice("");
    setData(null);
    setResult(null);
    setResultConfig(null);
    analysisConfigRef.current = null;
    setFilename(file.name);
    setStatus("parsing");
    setProgress(0);
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setError("CSVファイル（.csv）を選択してください。");
      setStatus("idle");
      return;
    }
    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      setError(`ファイルが大きすぎます（上限：${MAX_FILE_SIZE_MB}MB）。CSVを分割して再度お試しください。`);
      setStatus("idle");
      return;
    }

    const worker = new Worker("/csv-worker.js");
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.type === "progress") {
        setProgress(message.percent ?? 0);
      } else if (message.type === "loaded") {
        const nextData = message as WorkerMessage & DataSet;
        setData({
          headers: nextData.headers ?? [],
          availableFields: nextData.availableFields ?? [],
          previewRows: nextData.previewRows ?? [],
          rowCount: nextData.rowCount ?? 0,
          excluded: nextData.excluded ?? 0,
          missing: nextData.missing ?? {},
        });
        setStatus("loaded");
        setProgress(100);
        const missingHeaders = fields
          .filter((field) => !nextData.availableFields?.includes(field.name))
          .map((field) => field.name);
        const notes: string[] = [];
        if (missingHeaders.length) notes.push(`CSVにない項目：${missingHeaders.join("、")}`);
        if (nextData.excluded) notes.push(`列数が合わず除外した行：${nextData.excluded}件`);
        if (notes.length) setNotice(notes.join("　"));
        setXField("");
        setYField("__rows__");
        setAggregate("count");
      } else if (message.type === "result") {
        setResult(message.result ?? null);
        setResultConfig(analysisConfigRef.current);
        setStatus("loaded");
        setChartType("bar");
        setSorted(null);
      } else if (message.type === "error") {
        if (message.stage === "parse") resetWorker();
        setStatus(message.stage === "analyze" ? "loaded" : "idle");
        setError(message.message || "処理に失敗しました。内容を確認して再度お試しください。");
      }
    };
    worker.onerror = () => {
      resetWorker();
      setStatus("idle");
      setError("ファイルの読み込み中に問題が発生しました。ブラウザを再読み込みするか、CSVを分割してお試しください。");
    };
    worker.postMessage({
      type: "parse",
      file,
      fields: fields.map((field) => field.name),
      maxRows: MAX_ROWS,
      maxFileSizeMB: MAX_FILE_SIZE_MB,
    });
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    chooseFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    chooseFile(event.dataTransfer.files[0]);
  }

  function cancelLoading() {
    resetWorker();
    setStatus("idle");
    setData(null);
    setProgress(0);
    setError("");
  }

  function changeXField(value: string) {
    setXField(value);
    if (value && value === yField) {
      setYField("__rows__");
      setAggregate("count");
      setNotice("グループ分けする項目と集計する項目が同じため、集計する項目を「行数」に戻しました。");
    }
  }

  function changeYField(value: string) {
    setYField(value);
    setAggregate(value !== "__rows__" && fieldByName.get(value)?.yNumeric ? "sum" : "count");
  }

  function runAnalysis() {
    setError("");
    if (!xField) {
      setError("グループ分けする項目を選択してください。");
      return;
    }
    const worker = workerRef.current;
    if (!worker || !data) {
      setError("先にCSVファイルを読み込んでください。");
      return;
    }
    setStatus("analyzing");
    const config = {
      xField,
      yField,
      aggregate: canAggregate ? aggregate : "count",
      dateUnit,
      binCount,
    };
    analysisConfigRef.current = config;
    worker.postMessage({
      type: "analyze",
      config: { ...config, maxGroups: MAX_GROUPS },
      fieldTypes: Object.fromEntries(fields.map((field) => [field.name, field.type])),
    });
  }

  function sortBy(key: "label" | "value" | "count") {
    setSorted((current) => {
      if (current?.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }

  const showCount = !(resultYField === "__rows__" && resultAggregate === "count");
  const chartRows = useMemo(() => {
    const rows = result?.rows ?? [];
    return sortChart ? [...rows].sort((a, b) => b.value - a.value) : rows;
  }, [result, sortChart]);
  const yAxisLabel =
    resultYField === "__rows__"
      ? "件数"
      : `${resultY?.name ?? resultYField}（${aggregateOptions.find((option) => option.value === resultAggregate)?.label ?? "件数"}）`;

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="ホーム">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>
            <strong>{APP_NAME}</strong>
            <small>VISIT DATA ANALYZER</small>
          </span>
        </a>
        <div className="header-actions">
          <button className="text-button" onClick={() => setHelpOpen(true)}>使い方</button>
          <a className="sample-link" href="/samples/sample-visits.csv" download>
            <span aria-hidden="true">↓</span> サンプルCSV
          </a>
        </div>
      </header>

      <section className="intro">
        <div>
          <div className="eyebrow"><span className="eyebrow-dot" /> DATA INSIGHTS</div>
          <h1>来店データを、<span>見える形に。</span></h1>
          <p>CSVを読み込んで、項目を選ぶだけ。お店の傾向をかんたんに分析できます。</p>
        </div>
        <div className="intro-note">
          <span className="privacy-icon" aria-hidden="true">⌁</span>
          <span><b>データはお使いの端末内だけで処理</b><small>サーバーへ送信・保存されません</small></span>
        </div>
      </section>

      <div className="steps" aria-label="操作手順">
        {["CSVを読み込む", "データを確認", "分析する", "結果を見る"].map((label, index) => (
          <div className={`step ${index === 0 || (index === 1 && data) || (index === 2 && data) || (index === 3 && result) ? "step-active" : ""}`} key={label}>
            <span>{String(index + 1).padStart(2, "0")}</span>{label}
          </div>
        ))}
      </div>

      <section className="panel upload-panel">
        <div className="section-heading">
          <span className="step-number">01</span>
          <div><h2>CSVファイルを読み込む</h2><p>お使いの端末からファイルを選択してください。</p></div>
          <span className="section-meta">CSV / UTF-8</span>
        </div>
        <div
          className={`drop-zone ${dragging ? "drop-zone-active" : ""}`}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
        >
          <div className="upload-icon" aria-hidden="true">
            {status === "loaded" ? "✓" : <svg viewBox="0 0 24 24"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 15v4h14v-4" /></svg>}
          </div>
          <div className="drop-copy">
            <strong>{status === "loaded" ? "データを読み込みました" : status === "parsing" ? "CSVを読み込んでいます…" : "CSVファイルをここにドロップ"}</strong>
            <span>{status === "loaded" ? `${filename} · ${data?.rowCount.toLocaleString("ja-JP")} 行` : "または、ファイルを選択してください"}</span>
          </div>
          {status === "parsing" ? (
            <button className="button button-muted" onClick={cancelLoading}>キャンセル</button>
          ) : (
            <button className="button button-primary" onClick={() => fileInput.current?.click()}>
              {data ? "別のファイルを選ぶ" : "ファイルを選択"}
            </button>
          )}
          <input ref={fileInput} className="visually-hidden" type="file" accept=".csv,text/csv" onChange={onFileChange} />
          {status === "parsing" && (
            <div className="progress-wrap" aria-live="polite">
              <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
              <span>{progress}%</span>
            </div>
          )}
        </div>
        <div className="upload-foot"><span>最大 {MAX_FILE_SIZE_MB}MB</span><span className="bullet">·</span><span>{MAX_ROWS.toLocaleString("ja-JP")}行まで</span><span className="bullet">·</span><span>UTF-8形式</span></div>
        {error && <div className="alert alert-error" role="alert"><span>!</span><p>{error}</p></div>}
      </section>

      <section className={`panel data-panel ${!data ? "panel-locked" : ""}`}>
        <div className="section-heading">
          <span className="step-number">02</span>
          <div><h2>データを確認</h2><p>読み込んだデータの内容を確認できます。</p></div>
          {data && <div className="data-badge"><span /> 読込完了</div>}
        </div>
        {data ? (
          <>
            <div className="summary-grid">
              <div className="summary-item"><span>ファイル名</span><strong title={filename}>{filename}</strong></div>
              <div className="summary-item"><span>データ件数</span><strong>{data.rowCount.toLocaleString("ja-JP")}<small> 件</small></strong></div>
              <div className="summary-item"><span>カラム数</span><strong>{data.headers.length}<small> 項目</small></strong></div>
              {data.excluded > 0 && <div className="summary-item summary-warning"><span>除外した行</span><strong>{data.excluded}<small> 件</small></strong></div>}
            </div>
            {notice && <div className="alert alert-info"><span>i</span><p>{notice}</p></div>}
            <div className="tabs" role="tablist">
              <button className={tab === "preview" ? "tab active" : "tab"} role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>データプレビュー <span>{Math.min(data.rowCount, PREVIEW_ROWS)}</span></button>
              <button className={tab === "fields" ? "tab active" : "tab"} role="tab" aria-selected={tab === "fields"} onClick={() => setTab("fields")}>データ項目一覧 <span>{fields.length}</span></button>
            </div>
            {tab === "preview" ? (
              <div className="table-scroll preview-scroll">
                <table className="preview-table">
                  <thead><tr>{data.headers.map((header, index) => <th className={index === 0 ? "sticky-first" : ""} key={`${header}-${index}`}>{header}</th>)}</tr></thead>
                  <tbody>
                    {data.previewRows.slice(0, PREVIEW_ROWS).map((row, rowIndex) => (
                      <tr key={rowIndex}>{data.headers.map((_, columnIndex) => <td className={columnIndex === 0 ? "sticky-first" : ""} key={columnIndex}>{row[columnIndex] || <span className="empty-cell">—</span>}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="catalog">
                {fieldCategories.map((category) => (
                  <div className="catalog-group" key={category}>
                    <h3>{category}</h3>
                    <div className="catalog-fields">
                      {fields.filter((field) => field.category === category).map((field) => {
                        const present = data.availableFields.includes(field.name);
                        return (
                          <div className={`catalog-field ${present ? "" : "catalog-missing"}`} key={field.name}>
                            <strong>{field.name}</strong><span>{displayType(field.type)}</span>
                            <small>{present ? `${field.type !== "number-continuous" ? "X軸" : "X軸"}${field.yNumeric ? "・Y軸" : ""}` : "CSVに含まれていません"}</small>
                            {present && data.missing[field.name] > 0 && <em>欠損 {data.missing[field.name].toLocaleString("ja-JP")}件</em>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <p className="catalog-note">来店IDはプレビューに表示されますが、分析対象には含まれません。</p>
              </div>
            )}
          </>
        ) : (
          <div className="empty-state"><span className="empty-state-icon">▤</span><p>CSVを読み込むと、ここにデータの内容が表示されます。</p></div>
        )}
      </section>

      <section className={`panel analysis-panel ${!data ? "panel-locked" : ""}`}>
        <div className="section-heading">
          <span className="step-number">03</span>
          <div><h2>分析する</h2><p>どの項目で分けて、何を集計するか選んでください。</p></div>
        </div>
        <div className="analysis-controls">
          <label className="form-field">
            <span>グループ分けする項目 <b>必須</b></span>
            <select value={xField} onChange={(event) => changeXField(event.target.value)} disabled={!data}>
              <option value="">項目を選択してください</option>
              {fieldCategories.map((category) => (
                <optgroup label={category} key={category}>
                  {xOptions.filter((field) => field.category === category).map((field) => <option value={field.name} key={field.name}>{field.name}</option>)}
                </optgroup>
              ))}
            </select>
            <small>例：曜日ごと、店舗ごとに分けて比較します。</small>
          </label>
          <label className="form-field">
            <span>集計する項目</span>
            <select value={yField} onChange={(event) => changeYField(event.target.value)} disabled={!data}>
              <option value="__rows__">（行数）</option>
              {fieldCategories.map((category) => (
                <optgroup label={category} key={category}>
                  {yOptions.filter((field) => field.category === category).map((field) => <option value={field.name} key={field.name}>{field.name}</option>)}
                </optgroup>
              ))}
            </select>
            <small>{canAggregate ? "数値を合計・平均などで集計できます。" : "文字項目は空欄でない件数を数えます。"}</small>
          </label>
          <label className="form-field">
            <span>集計方法</span>
            <select value={yField === "__rows__" || !canAggregate ? "count" : aggregate} onChange={(event) => setAggregate(event.target.value)} disabled={!data || !canAggregate || yField === "__rows__"}>
              {aggregateOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
            </select>
            <small>{!canAggregate && yField !== "__rows__" ? "この項目では件数のみ集計できます。" : "項目に合わせて集計方法を選べます。"}</small>
          </label>
        </div>
        {selectedX?.type === "date" && (
          <div className="detail-options">
            <label className="form-field compact-field"><span>日付の単位</span><select value={dateUnit} onChange={(event) => setDateUnit(event.target.value)}><option value="day">日ごと</option><option value="week">週ごと（月曜始まり）</option><option value="month">月ごと</option></select></label>
          </div>
        )}
        {selectedX?.type === "number-continuous" && (
          <div className="detail-options">
            <label className="form-field compact-field"><span>数値の分け方</span><select value={binCount} onChange={(event) => setBinCount(event.target.value)}><option value="5">5段階</option><option value="10">10段階</option><option value="20">20段階</option><option value="30">30段階</option></select></label>
            <span className="detail-help">値を範囲に分けて、傾向を見やすくします。</span>
          </div>
        )}
        <div className="analysis-footer">
          {error && <div className="inline-error" role="alert">{error}</div>}
          <button className="button button-primary run-button" onClick={runAnalysis} disabled={!data || status === "analyzing"}>
            {status === "analyzing" ? <><span className="spinner" /> 分析しています…</> : <>分析を実行する <span aria-hidden="true">→</span></>}
          </button>
        </div>
      </section>

      <section className={`panel results-panel ${!result ? "panel-locked" : ""}`}>
        <div className="section-heading results-heading">
          <span className="step-number">04</span>
          <div><h2>分析結果</h2><p>{result ? `${resultX?.name ?? resultXField}別の${yAxisLabel}を表示しています。` : "分析を実行すると、結果がここに表示されます。"}</p></div>
          {result && <span className="result-count">{result.rows.length.toLocaleString("ja-JP")} グループ</span>}
        </div>
        {result ? (
          <>
            {resultIsStale && <div className="alert alert-info"><span>i</span><p>設定が変更されています。現在表示中の結果に反映するには、もう一度分析を実行してください。</p></div>}
            {result.excludedX > 0 && <div className="alert alert-info"><span>i</span><p>X軸の値が空の行：{result.excludedX.toLocaleString("ja-JP")}件は集計から除外しました。</p></div>}
            {result.groupedNotice && <div className="alert alert-info"><span>i</span><p>項目の種類が多いため、上位{result.displayLimit ?? MAX_GROUPS - 1}件と「その他」にまとめて表示しています。</p></div>}
            <div className="result-toolbar">
              <div className="chart-switcher" role="group" aria-label="グラフの種類">
                <button className={chartType === "bar" ? "chart-tab selected" : "chart-tab"} onClick={() => setChartType("bar")}><span className="chart-glyph bars">▮▮▮</span> 棒</button>
                <button className={chartType === "line" ? "chart-tab selected" : "chart-tab"} onClick={() => setChartType("line")}><span className="chart-glyph">⌁</span> 折れ線</button>
                <button className={chartType === "scatter" ? "chart-tab selected" : "chart-tab"} disabled={!scatterEnabled} title={scatterEnabled ? "散布図" : "X軸・Y軸ともに数値の項目を選ぶと使えます"} onClick={() => setChartType("scatter")}><span className="chart-glyph">⠿</span> 散布図</button>
              </div>
              {chartType === "bar" && <button className={`sort-toggle ${sortChart ? "sort-toggle-on" : ""}`} onClick={() => setSortChart((value) => !value)}>{sortChart ? "値の大きい順" : "標準順"} <span>↕</span></button>}
            </div>
            <div className="visualization-grid">
              <div className="chart-card">
                <div className="chart-card-heading"><div><strong>{resultX?.name ?? resultXField}別の{yAxisLabel}</strong><small>各グループの分布を表示</small></div><span className="chart-dot" /></div>
                <Chart rows={chartRows} type={chartType} xLabel={resultX?.name ?? resultXField} yLabel={yAxisLabel} aggregate={resultAggregate} />
              </div>
              <div className="result-table-card">
                <div className="chart-card-heading"><div><strong>集計テーブル</strong><small>列名を押すと並べ替えできます</small></div><span className="table-count">{visibleResultRows.length}件</span></div>
                <div className="table-scroll result-table-scroll">
                  <table className="result-table">
                    <thead><tr>
                      <th><button onClick={() => sortBy("label")}>{resultX?.name ?? resultXField}{sortIndicator(sorted, "label")}</button></th>
                      <th className="numeric"><button onClick={() => sortBy("value")}>{yAxisLabel}{sortIndicator(sorted, "value")}</button></th>
                      {showCount && <th className="numeric"><button onClick={() => sortBy("count")}>件数{sortIndicator(sorted, "count")}</button></th>}
                    </tr></thead>
                    <tbody>{visibleResultRows.map((row, index) => <tr key={`${row.label}-${index}`}><td title={row.label}>{row.label}</td><td className="numeric">{formatValue(row.value, resultAggregate)}</td>{showCount && <td className="numeric muted-number">{row.count.toLocaleString("ja-JP")}</td>}</tr>)}</tbody>
                    {(resultAggregate === "sum" || resultAggregate === "count") && <tfoot><tr><th>合計</th><th className="numeric">{formatValue(visibleResultRows.reduce((total, row) => total + row.value, 0), resultAggregate)}</th>{showCount && <th className="numeric">{visibleResultRows.reduce((total, row) => total + row.count, 0).toLocaleString("ja-JP")}</th>}</tr></tfoot>}
                  </table>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="empty-state result-empty"><span className="empty-state-icon chart-empty-icon">▥</span><p>項目を選んで「分析を実行する」を押してください。</p><small>グラフと集計表が自動で作成されます。</small></div>
        )}
      </section>

      <footer className="footer"><span>{APP_NAME}</span><span>入力データはブラウザ内で処理され、外部へ送信されません。</span></footer>

      {helpOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHelpOpen(false); }}>
          <section className="help-dialog" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <button className="modal-close" aria-label="閉じる" onClick={() => setHelpOpen(false)}>×</button>
            <span className="eyebrow">QUICK GUIDE</span>
            <h2 id="help-title">使い方</h2>
            <ol><li><b>CSVを読み込む</b><span>UTF-8形式のCSVを選択します。</span></li><li><b>項目を選ぶ</b><span>グループ分けする項目と集計する項目を指定します。</span></li><li><b>結果を確認する</b><span>グラフの種類を切り替えたり、表を並べ替えたりできます。</span></li></ol>
            <button className="button button-primary modal-done" onClick={() => setHelpOpen(false)}>わかりました</button>
          </section>
        </div>
      )}
      <div className="mobile-notice">このツールはPCまたはタブレットでご利用ください。</div>
    </main>
  );
}

function sortIndicator(
  sorted: { key: "label" | "value" | "count"; direction: "asc" | "desc" } | null,
  key: "label" | "value" | "count",
) {
  if (sorted?.key !== key) return <span className="sort-indicator">↕</span>;
  return <span className="sort-indicator">{sorted.direction === "asc" ? "↑" : "↓"}</span>;
}

function formatValue(value: number, aggregate: string) {
  const formatted = aggregate === "average" ? Math.round(value * 10) / 10 : Math.round(value);
  return numberFormat.format(formatted);
}

function Chart({
  rows,
  type,
  xLabel,
  yLabel,
  aggregate,
}: {
  rows: AnalysisRow[];
  type: "bar" | "line" | "scatter";
  xLabel: string;
  yLabel: string;
  aggregate: string;
}) {
  const width = 760;
  const height = 300;
  const left = 54;
  const right = 18;
  const top = 20;
  const bottom = 54;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const minValue = Math.min(0, ...rows.map((row) => row.value));
  const maxValue = Math.max(0, ...rows.map((row) => row.value));
  const valueRange = maxValue - minValue || 1;
  const yForValue = (value: number) => top + ((maxValue - value) / valueRange) * plotHeight;
  const baseline = yForValue(0);
  const tickIndexes = new Set(
    rows
      .map((_, index) => index)
      .filter((index) => index % Math.ceil(rows.length / 7) === 0 || index === rows.length - 1),
  );
  const numericKeys = rows.map((row) => Number(row.key)).filter(Number.isFinite);
  const minKey = Math.min(...numericKeys);
  const maxKey = Math.max(...numericKeys);
  const points = rows.map((row, index) => {
    const position =
      type === "scatter" && Number.isFinite(Number(row.key)) && maxKey !== minKey
        ? (Number(row.key) - minKey) / (maxKey - minKey)
        : rows.length === 1
          ? 0.5
          : index / (rows.length - 1);
    return {
    x: left + position * plotWidth,
    y: yForValue(row.value),
    row,
    };
  });
  const linePath = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const description = rows.length
    ? `${xLabel}別の${yLabel}。${rows.reduce((best, row) => row.value > best.value ? row : best, rows[0]).label}が最大です。`
    : "表示できるデータがありません。";

  return (
    <div className="chart-wrap">
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={description}>
        {[0, 1, 2, 3].map((step) => {
          const y = top + (plotHeight / 3) * step;
          const value = maxValue - (valueRange * step) / 3;
          return (
            <g key={step}>
              <line className="chart-gridline" x1={left} x2={width - right} y1={y} y2={y} />
              <text className="chart-tick" x={left - 10} y={y + 4} textAnchor="end">{formatValue(value, aggregate)}</text>
            </g>
          );
        })}
        <line className="chart-axis" x1={left} x2={width - right} y1={top + plotHeight} y2={top + plotHeight} />
        {type === "bar" && rows.map((row, index) => {
          const slotWidth = plotWidth / rows.length;
          const barWidth = Math.max(2, Math.min(42, slotWidth * 0.62));
          const valueY = yForValue(row.value);
          const barHeight = Math.abs(baseline - valueY);
          const x = left + index * slotWidth + (slotWidth - barWidth) / 2;
          return (
            <g key={`${row.label}-${index}`}>
              <rect className="chart-bar" x={x} y={Math.min(baseline, valueY)} width={barWidth} height={barHeight} rx="3">
                <title>{row.label}: {formatValue(row.value, aggregate)}（{row.count}件）</title>
              </rect>
              {tickIndexes.has(index) && (
                <text className="chart-label" x={x + barWidth / 2} y={top + plotHeight + 20} textAnchor="middle">
                  {shortLabel(row.label)}
                </text>
              )}
            </g>
          );
        })}
        {type === "line" && (
          <>
            <path className="chart-line" d={linePath} />
            {points.map((point, index) => (
              <g key={`${point.row.label}-${index}`}>
                <circle className="chart-point" cx={point.x} cy={point.y} r="4">
                  <title>{point.row.label}: {formatValue(point.row.value, aggregate)}（{point.row.count}件）</title>
                </circle>
                {tickIndexes.has(index) && (
                  <text className="chart-label" x={point.x} y={top + plotHeight + 20} textAnchor="middle">
                    {shortLabel(point.row.label)}
                  </text>
                )}
              </g>
            ))}
          </>
        )}
        {type === "scatter" && points.map((point, index) => (
          <g key={`${point.row.label}-${index}`}>
            <circle className="scatter-point" cx={point.x} cy={point.y} r="5">
              <title>{point.row.label}: {formatValue(point.row.value, aggregate)}（{point.row.count}件）</title>
            </circle>
            {tickIndexes.has(index) && (
              <text className="chart-label" x={point.x} y={top + plotHeight + 20} textAnchor="middle">
                {shortLabel(point.row.label)}
              </text>
            )}
          </g>
        ))}
        <text className="chart-axis-title" x={left} y={height - 8}>{xLabel}</text>
      </svg>
      <div className="chart-legend"><span className="legend-swatch" />{yLabel}<span className="chart-x-label">X軸：{xLabel}</span></div>
    </div>
  );
}

function shortLabel(label: string) {
  return label.length > 10 ? `${label.slice(0, 9)}…` : label;
}
