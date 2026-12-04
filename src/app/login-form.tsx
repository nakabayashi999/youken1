"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

export default function LoginForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        setError(result.error || "ログインできませんでした。もう一度お試しください。");
        return;
      }

      setPassword("");
      router.refresh();
    } catch {
      setError("通信に失敗しました。接続を確認して、もう一度お試しください。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <a className="brand login-brand" href="#" aria-label="ホーム">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>
            <strong>飲食店来店データ クロス分析ツール</strong>
            <small>VISIT DATA ANALYZER</small>
          </span>
        </a>
        <div className="login-lock" aria-hidden="true">
          <svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></svg>
        </div>
        <h1>パスワードを入力</h1>
        <p className="login-description">利用を続けるには、パスワードを入力してください。</p>

        {configured ? (
          <form onSubmit={submit}>
            <label className="login-label" htmlFor="app-password">パスワード</label>
            <input
              id="app-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="パスワードを入力"
              required
              disabled={submitting}
            />
            {error && <p className="login-error" role="alert">{error}</p>}
            <button className="button button-primary login-submit" type="submit" disabled={submitting || !password}>
              {submitting ? <><span className="spinner" /> 確認しています…</> : "ログイン"}
            </button>
          </form>
        ) : (
          <p className="login-setup-error" role="alert">
            認証パスワードが設定されていません。管理者は `.env.local` に `APP_PASSWORD` を設定し、アプリを再起動してください。
          </p>
        )}
        <p className="login-footnote">ログイン状態はブラウザーを閉じるまで保持されます。</p>
      </section>
    </main>
  );
}
