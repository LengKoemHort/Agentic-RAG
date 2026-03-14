"use client";

import React from "react";
import { UserProvider } from "@/context/UserContext";

export default function VLayout({ children }: { children: React.ReactNode }) {
  return (
    <UserProvider>
      {children}
    </UserProvider>
  );
}
