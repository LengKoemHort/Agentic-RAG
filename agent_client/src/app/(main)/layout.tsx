"use client";

import React, { useEffect, useState } from "react";
import LanguageSync from "@/components/LanguageSync";
import Sidebar from "@/components/Sidebar/Sidebar";
import MobileHeader from "@/components/mobile/mobile-header";
import MobileSidebar from "@/components/mobile/mobile-sidebar";
import useIsMobile from "@/context/IsMobileContext";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChatProvider } from "@/context/ChatContext";
import { getAccessToken } from "@/lib/token-store";
import { cn } from "@/lib/utils";
import { usePathname, useRouter } from "next/navigation";
import { UserProvider } from "@/context/UserContext";
import { LoadingScreen } from "@/components/LoadingScreen";
import SessionExpiredToast from "@/components/SessionExpiredToast";
import { onSessionExpired } from "@/store/sessionStore";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [showSessionExpired, setShowSessionExpired] = useState(false);
  const isChatRoute = pathname === "/c" || pathname?.startsWith("/c/");

  // Listen for session expired events
  useEffect(() => {
    const unsubscribe = onSessionExpired(() => {
      setShowSessionExpired(true);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      router.replace("/login");
    } else {
      setAuthChecked(true);
    }
  }, [router]);

  useEffect(() => {
    if (!isMobile && sidebarMobileOpen) {
      setSidebarMobileOpen(false);
    }
  }, [isMobile, sidebarMobileOpen]);

  if (!authChecked) {
    return <LoadingScreen />;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <UserProvider>
        <LanguageSync />
        <ChatProvider>
          <SessionExpiredToast
            show={showSessionExpired}
            onClose={() => setShowSessionExpired(false)}
            countdown={5}
          />

          <div className="flex h-screen bg-transparent">
            <div className="hidden md:flex md:h-screen md:flex-shrink-0 border-r border-border/70 bg-sidebar/70 backdrop-blur-xl">
              <Sidebar
                open={sidebarOpen}
                setOpen={setSidebarOpen}
                isMobile={false}
              />
            </div>

            <div className="flex flex-col flex-1 min-h-0">
              <div className="block md:hidden">
                <MobileHeader
                  sidebarOpen={sidebarMobileOpen}
                  setSidebarOpen={setSidebarMobileOpen}
                />
              </div>

              <div className="block md:hidden h-16"></div>

              {isMobile && sidebarMobileOpen && (
                <MobileSidebar
                  open={sidebarMobileOpen}
                  setOpen={setSidebarMobileOpen}
                  isMobile={isMobile}
                />
              )}

              <main
                className={cn(
                  "flex-1 min-h-0 min-w-0 px-3 pt-1 sm:px-4 md:px-5 md:pt-2",
                  isChatRoute
                    ? "overflow-hidden pb-0"
                    : "overflow-auto pb-3 sm:pb-4 md:pb-5",
                )}
              >
                {children}
              </main>
            </div>
          </div>

          <div id="popup-root" />
        </ChatProvider>
      </UserProvider>
    </QueryClientProvider>
  );
}
