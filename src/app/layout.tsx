import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "飲食店来店データ クロス分析ツール",
  description: "来店データのCSVをブラウザ内でクロス分析するツールです。",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
