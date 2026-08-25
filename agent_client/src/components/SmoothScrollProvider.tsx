"use client";

import { useSmoothScrollProvider } from "@/hooks/useSmoothScroll";

interface SmoothScrollProviderProps {
  children: React.ReactNode;
}

export default function SmoothScrollProvider({ children }: SmoothScrollProviderProps) {
  useSmoothScrollProvider({
    duration: 800,
    disableOnReducedMotion: true,
  });
  
  return <>{children}</>;
}