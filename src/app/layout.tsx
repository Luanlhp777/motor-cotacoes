import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KartFlux | Cotações veiculares e gestão comercial",
  description: "Tecnologia que acelera negócios. Plataforma demonstrativa de cotações veiculares e gestão comercial.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
