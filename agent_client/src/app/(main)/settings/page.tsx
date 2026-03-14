"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProfile, updateProfile } from "@/services/users/user.service";
import { ArrowLeft, Loader2, Globe, Check } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

const languages = [
  { code: "en", name: "English", nativeName: "English" },
  { code: "km", name: "Khmer", nativeName: "ខ្មែរ" },
] as const;

export default function SettingsPage() {
  const router = useRouter();
  const { user: contextUser, refreshUser } = useUser();
  const queryClient = useQueryClient();
  const [selectedLanguage, setSelectedLanguage] = useState<string>("en");

  const { data: user, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: getProfile,
  });

  useEffect(() => {
    if (user) {
      setSelectedLanguage(user.language || "en");
    }
  }, [user]);

  const updateLanguageMutation = useMutation({
    mutationFn: (language: string) => updateProfile({ language: language as 'en' | 'km' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile"] });
      refreshUser?.();
    },
  });

  const handleLanguageChange = (language: string) => {
    setSelectedLanguage(language);
    updateLanguageMutation.mutate(language);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#121212] py-8 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-4 mb-8">
          <button
            onClick={() => router.back()}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-gray-600 dark:text-gray-400" />
          </button>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Settings</h1>
        </div>

        {/* Settings Cards */}
        <div className="space-y-4">
          {/* Language Preference */}
          <div className="bg-white dark:bg-[#1e1e1e] rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
              <div className="flex items-center gap-3">
                <Globe className="w-5 h-5 text-primary" />
                <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Language Preference</h2>
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 ml-8">
                Choose your preferred language for the interface
              </p>
            </div>
            <div className="p-4">
              <div className="grid gap-2">
                {languages.map((lang) => (
                  <button
                    key={lang.code}
                    onClick={() => handleLanguageChange(lang.code)}
                    className={`flex items-center justify-between px-4 py-3 rounded-xl transition-all ${
                      selectedLanguage === lang.code
                        ? "bg-primary/10 border-2 border-primary"
                        : "bg-gray-50 dark:bg-[#2d2d2d] border-2 border-transparent hover:border-gray-200 dark:hover:border-gray-600"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-lg font-medium text-gray-900 dark:text-gray-100">
                        {lang.nativeName}
                      </span>
                      <span className="text-sm text-gray-500 dark:text-gray-400">
                        ({lang.name})
                      </span>
                    </div>
                    {selectedLanguage === lang.code && (
                      <Check className="w-5 h-5 text-primary" />
                    )}
                  </button>
                ))}
              </div>
              {updateLanguageMutation.isPending && (
                <div className="flex items-center gap-2 mt-3 text-sm text-gray-500 dark:text-gray-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </div>
              )}
            </div>
          </div>

          {/* Theme Settings */}
          <div className="bg-white dark:bg-[#1e1e1e] rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Appearance</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                Customize how the app looks
              </p>
            </div>
            <div className="p-4">
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-gray-50 dark:bg-[#2d2d2d]">
                <div>
                  <p className="font-medium text-gray-900 dark:text-gray-100">Theme</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Toggle dark or light mode</p>
                </div>
                <ThemeToggle />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
