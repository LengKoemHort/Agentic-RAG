"use client";

import React from "react";
import { Square, Loader2 } from "lucide-react";

interface StopButtonProps {
  onClick: () => void;
  isLoading?: boolean;
  className?: string;
}

export default function StopButton({
  onClick,
  isLoading = false,
  className = "",
}: StopButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!isLoading}
      className={`
        rounded-full bg-red-500 p-2 
        transition-all duration-300 
        hover:bg-red-600 hover:scale-105 
        active:scale-95
        disabled:opacity-50 disabled:cursor-not-allowed
        relative group
        focus:outline-none focus:ring-2 focus:ring-red-400 focus:ring-offset-2
        ${className}
      `}
      aria-label="Stop AI response"
      title="Stop AI response (clicking stops the current operation)"
    >
      {/* Square icon - Stop symbol */}
      <Square className="w-4 h-4 sm:w-5 sm:h-5 text-white relative z-10" />

      {/* Spinning loader overlay */}
      {isLoading && (
        <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 text-white animate-spin absolute inset-0 m-auto" />
      )}

      {/* Tooltip on hover */}
      <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 bg-gray-900 text-white text-xs rounded px-2 py-1 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none">
        Stop generating
      </div>
    </button>
  );
}
