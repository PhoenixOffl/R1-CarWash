import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "R1 Car Wash",
  description: "R1 Car Wash billing and loyalty",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
