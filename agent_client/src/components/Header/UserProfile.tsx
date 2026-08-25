import { UserPen, Settings, LogOut } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { clearTokens } from "@/lib/token-store";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import Link from "next/link";
import Image from "next/image";

export default function UserProfile() {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { user } = useUser();

  const userNameInitials =
    (user?.first_name?.[0] || "") + (user?.last_name?.[0] || "");

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
  const avatarUrl = user?.avatar
    ? (user.avatar.startsWith("http") || user.avatar.startsWith("/") ? user.avatar : `${API_BASE_URL}${user.avatar}`)
    : null;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const Logout = () => {
    clearTokens();
    router.push("/login");
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setOpen(!open)}
        aria-label="Toggle user profile menu"
      >
        <div className="avatar avatar-online avatar-placeholder rounded-full border border-border/70">
          {avatarUrl ? (
            <div className="h-9 w-9 overflow-hidden rounded-full">
              <Image
                src={avatarUrl}
                alt="Avatar"
                width={36}
                height={36}
                unoptimized
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="w-9 rounded-full bg-base-100 text-foreground hover:cursor-pointer">
              <span className="text-sm font-medium">{userNameInitials}</span>
            </div>
          )}
        </div>
      </button>

      {open && (
        <ul className="absolute bottom-full right-0 z-50 mb-2 w-40 rounded-lg border border-border/70 bg-base/95 p-1.5 text-sm shadow-xl backdrop-blur-xl">
          <li>
            <Link
              href="/profile"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-900"
            >
              <UserPen size={16} /> Profile
            </Link>
          </li>
          <li>
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-900"
            >
              <Settings size={16} /> Settings
            </Link>
          </li>
          <li className="border-t border-gray-200 dark:border-gray-700 my-1"></li>
          <li>
            <button
              onClick={Logout}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-red-600 hover:bg-gray-100 dark:hover:bg-gray-900"
            >
              <LogOut size={16} /> Logout
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}
