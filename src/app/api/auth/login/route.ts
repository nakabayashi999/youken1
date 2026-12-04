import { cookies } from "next/headers";
import {
  authCookieName,
  createSessionToken,
  isAuthConfigured,
  verifyPassword,
} from "@/lib/auth";

export async function POST(request: Request) {
  if (!isAuthConfigured()) {
    return Response.json(
      { error: "認証パスワードが設定されていません。管理者にお問い合わせください。" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 4096) {
    return Response.json({ error: "入力内容が大きすぎます。" }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "入力内容を確認して、もう一度お試しください。" }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("password" in body) ||
    typeof body.password !== "string"
  ) {
    return Response.json({ error: "パスワードを入力してください。" }, { status: 400 });
  }

  if (!verifyPassword(body.password)) {
    return Response.json(
      { error: "パスワードが違います。もう一度入力してください。" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const cookieStore = await cookies();
  cookieStore.set(authCookieName, createSessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
  });

  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
