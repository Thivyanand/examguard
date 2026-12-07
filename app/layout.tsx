import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ExamGuard",
  description: "Secure, browser-based assessments"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
