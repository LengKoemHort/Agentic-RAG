import React from "react";
import "@/app/globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";
import SmoothScrollProvider from "@/components/SmoothScrollProvider";
import { UnhandledErrorBoundary } from "@/components/UnhandledErrorBoundary";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        <link rel="icon" href="/favicon.ico" />
      </head>
      <body
        className="min-h-screen"
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="data-theme"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <SmoothScrollProvider>
            <UnhandledErrorBoundary>
              {children}
            </UnhandledErrorBoundary>
          </SmoothScrollProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
