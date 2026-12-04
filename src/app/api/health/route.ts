export function GET() {
  return Response.json(
    {
      status: "ok",
      appName: process.env.NEXT_PUBLIC_APP_NAME || "飲食店来店データ クロス分析ツール",
      environment: process.env.VERCEL_ENV || "development",
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null,
      timestamp: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
