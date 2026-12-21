import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BrickVault — Inventaire LEGO & Scan IA",
  description:
    "Gérez vos sets LEGO, vos pièces manquantes et retrouvez-les par caméra IA.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body className="min-h-screen bg-zinc-950 text-zinc-100 antialiased">
        {children}
      </body>
    </html>
  );
}
