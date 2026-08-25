"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getProfile, updateProfile, updateAvatar } from "@/services/users/user.service";
import { Camera, Save, ArrowLeft, Loader2, X, Eye, Upload } from "lucide-react";
import Image from "next/image";

export default function ProfilePage() {
  const router = useRouter();
  const { user: contextUser, refreshUser } = useUser();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);
  const [formData, setFormData] = useState({
    first_name: "",
    last_name: "",
    email: "",
  });

  const { data: user, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: getProfile,
  });

  useEffect(() => {
    if (user) {
      setFormData({
        first_name: user.first_name || "",
        last_name: user.last_name || "",
        email: user.email || "",
      });
    }
  }, [user]);

  const updateProfileMutation = useMutation({
    mutationFn: updateProfile,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile"] });
      refreshUser?.();
      setIsEditing(false);
    },
  });

  const updateAvatarMutation = useMutation({
    mutationFn: updateAvatar,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["profile"] });
      refreshUser?.();
      setShowAvatarModal(false);
    },
  });

  const handleAvatarClick = () => {
    if (avatarUrl) {
      setShowAvatarModal(true);
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      updateAvatarMutation.mutate(file);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateProfileMutation.mutate(formData);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const displayUser = user || contextUser;
  const initials = `${displayUser?.first_name?.[0] || ""}${displayUser?.last_name?.[0] || ""}`.toUpperCase();

  const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "";
  const avatarUrl = displayUser?.avatar
    ? (displayUser.avatar.startsWith("http") || displayUser.avatar.startsWith("/") ? displayUser.avatar : `${API_BASE_URL}${displayUser.avatar}`)
    : null;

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
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Profile</h1>
        </div>

        {/* Profile Card */}
        <div className="bg-white dark:bg-[#1e1e1e] rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 overflow-hidden">
          {/* Avatar Section */}
          <div className="bg-gradient-to-r from-primary to-primary/80 px-6 py-8">
            <div className="flex flex-col items-center">
              <div className="relative">
                <div
                  className="w-24 h-24 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center text-white text-3xl font-bold border-4 border-white/30 cursor-pointer group"
                  onClick={handleAvatarClick}
                >
                  {avatarUrl ? (
                    <Image
                      src={avatarUrl}
                      alt="Avatar"
                      width={96}
                      height={96}
                      unoptimized
                      className="w-full h-full rounded-full object-cover"
                    />
                  ) : (
                    initials
                  )}
                  <div className="absolute inset-0 rounded-full bg-black/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <Camera className="w-6 h-6 text-white" />
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </div>
              <h2 className="mt-4 text-xl font-semibold text-white">
                {displayUser?.first_name} {displayUser?.last_name}
              </h2>
              <p className="text-white/80">@{displayUser?.username}</p>
            </div>
          </div>

          {/* Profile Form */}
          <form onSubmit={handleSubmit} className="p-6 space-y-6">
            {/* Username (read-only) */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Username
              </label>
              <input
                type="text"
                value={displayUser?.username || ""}
                disabled
                className="w-full px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-[#2d2d2d] text-gray-500 dark:text-gray-400 cursor-not-allowed"
              />
            </div>

            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Email
              </label>
              <input
                type="email"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                disabled={!isEditing}
                className={`w-full px-4 py-2 rounded-lg border transition-colors ${
                  isEditing
                    ? "border-primary bg-white dark:bg-[#1e1e1e] text-gray-900 dark:text-gray-100"
                    : "border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-[#2d2d2d] text-gray-500 dark:text-gray-400"
                }`}
              />
            </div>

            {/* First Name */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                First Name
              </label>
              <input
                type="text"
                value={formData.first_name}
                onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                disabled={!isEditing}
                className={`w-full px-4 py-2 rounded-lg border transition-colors ${
                  isEditing
                    ? "border-primary bg-white dark:bg-[#1e1e1e] text-gray-900 dark:text-gray-100"
                    : "border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-[#2d2d2d] text-gray-500 dark:text-gray-400"
                }`}
              />
            </div>

            {/* Last Name */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Last Name
              </label>
              <input
                type="text"
                value={formData.last_name}
                onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                disabled={!isEditing}
                className={`w-full px-4 py-2 rounded-lg border transition-colors ${
                  isEditing
                    ? "border-primary bg-white dark:bg-[#1e1e1e] text-gray-900 dark:text-gray-100"
                    : "border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-[#2d2d2d] text-gray-500 dark:text-gray-400"
                }`}
              />
            </div>

            {/* Employee ID (read-only) */}
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Employee ID
              </label>
              <input
                type="text"
                value={displayUser?.employee_id || "N/A"}
                disabled
                className="w-full px-4 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-[#2d2d2d] text-gray-500 dark:text-gray-400 cursor-not-allowed"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 pt-4">
              {!isEditing ? (
                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="flex-1 py-2 px-4 rounded-lg bg-primary text-white font-medium hover:bg-primary/90 transition-colors"
                >
                  Edit Profile
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      setFormData({
                        first_name: displayUser?.first_name || "",
                        last_name: displayUser?.last_name || "",
                        email: displayUser?.email || "",
                      });
                    }}
                    className="flex-1 py-2 px-4 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={updateProfileMutation.isPending}
                    className="flex-1 py-2 px-4 rounded-lg bg-primary text-white font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {updateProfileMutation.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        Save
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Avatar View Modal */}
      {showAvatarModal && avatarUrl && (
        <div
          className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
          onClick={() => setShowAvatarModal(false)}
        >
          <div
            className="bg-white dark:bg-[#1e1e1e] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-gray-700">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Profile Picture</h3>
              <button
                onClick={() => setShowAvatarModal(false)}
                className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              >
                <X className="w-5 h-5 text-gray-500 dark:text-gray-400" />
              </button>
            </div>

            {/* Avatar Image */}
            <div className="p-6 flex justify-center">
              <Image
                src={avatarUrl}
                alt="Avatar"
                width={256}
                height={256}
                unoptimized
                className="w-64 h-64 rounded-full object-cover border-4 border-gray-200 dark:border-gray-700"
              />
            </div>

            {/* Modal Actions */}
            <div className="flex gap-3 p-4 border-t border-gray-200 dark:border-gray-700">
              <button
                onClick={() => {
                  fileInputRef.current?.click();
                }}
                className="flex-1 py-2 px-4 rounded-lg bg-primary text-white font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4" />
                Change Photo
              </button>
              <button
                onClick={() => setShowAvatarModal(false)}
                className="flex-1 py-2 px-4 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 font-medium hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading Overlay for Avatar Upload */}
      {updateAvatarMutation.isPending && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-[#1e1e1e] rounded-2xl p-6 flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-gray-700 dark:text-gray-300">Uploading photo...</p>
          </div>
        </div>
      )}
    </div>
  );
}
