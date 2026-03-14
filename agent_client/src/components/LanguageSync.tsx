"use client";

import { useEffect } from "react";

import { useUser } from "@/context/UserContext";

export default function LanguageSync() {
  const { user } = useUser();
  const nextLanguage = user?.language === "km" ? "km" : "en";

  useEffect(() => {
    document.documentElement.lang = nextLanguage;
  }, [nextLanguage]);

  return null;
}
