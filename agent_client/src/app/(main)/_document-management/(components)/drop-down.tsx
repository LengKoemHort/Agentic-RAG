"use client";

import { useRef, useEffect, useState } from "react";

interface Option {
  label: string;
  value: string;
}

interface SelectDropdownProps {
  options: Option[];
  onValueChange?: (value: string) => void;
  defaultValue?: string;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export default function SelectDropdown({
  options,
  onValueChange,
  value,
  placeholder,
  className,
  disabled = false,
}: Omit<SelectDropdownProps, "defaultValue"> & { value?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedValue, setSelectedValue] = useState(value || "");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const rootClassName = className?.trim()
    ? className
    : "w-full sm:w-52 lg:w-56";

  useEffect(() => {
    if (value !== undefined) {
      setSelectedValue(value);
    }
  }, [value]);

  const selectedLabel =
    selectedValue === "all"
      ? placeholder || "All"
      : options.find((opt) => opt.value === selectedValue)?.label || placeholder;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const handleSelect = (optionValue: string) => {
    setSelectedValue(optionValue);
    onValueChange?.(optionValue);
    setIsOpen(false);
  };

  const hasSelection = selectedValue !== "" && selectedValue !== "all";

  return (
    <div className={`relative min-w-[11rem] ${rootClassName}`} ref={dropdownRef}>
      <button
        type="button"
        className={`flex h-10 w-full items-center justify-between rounded-xl border px-3.5 py-2 text-sm transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 ${
          isOpen
            ? "border-primary/35 bg-primary/5 text-base-content shadow-[0_10px_24px_rgba(15,23,42,0.08)]"
            : "border-border/70 bg-base-100/92 shadow-[0_4px_12px_rgba(15,23,42,0.04)] hover:border-primary/20 hover:bg-base-100"
        } ${hasSelection ? "font-medium text-base-content/88" : "font-normal text-base-content/58"} ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
        onClick={() => !disabled && setIsOpen(!isOpen)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <span className="min-w-0 truncate text-left">{selectedLabel}</span>
        <svg
          className={`h-4 w-4 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180 text-primary' : 'text-base-content/45'}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {isOpen && (
        <div className="absolute left-0 z-[100] mt-2 min-w-full overflow-hidden rounded-xl border border-border/70 bg-base-100/96 p-1.5 text-base-content shadow-[0_16px_36px_rgba(15,23,42,0.12)] backdrop-blur-sm">
          <ul className="max-h-72 space-y-1 overflow-auto">
            {options.map((option, index) => {
              const isSelected = option.value === selectedValue;

              return (
                <li key={`${index}`}>
                  <button
                    type="button"
                    title={option.label}
                    onClick={() => handleSelect(option.value)}
                    className={`w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm leading-5 transition-colors duration-150 ${
                      isSelected
                        ? "bg-primary/10 font-medium text-primary"
                        : "text-base-content/78 hover:bg-primary/6 hover:text-base-content"
                    }`}
                  >
                    <span className="block truncate">{option.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
