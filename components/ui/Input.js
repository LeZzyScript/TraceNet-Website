"use client";

import { useState } from "react";

export function Field({ label, children }) {
  return (
    <div className="mb-4">
      <label className="block text-xs font-bold text-ink-700 mb-1.5">
        {label}
      </label>
      {children}
    </div>
  );
}

const fieldClasses =
  "w-full border-[1.6px] border-line bg-white rounded-sm px-3.5 py-3 text-base sm:text-sm text-ink-900 font-medium placeholder:text-ink-400 placeholder:font-normal focus:outline-none focus:ring-2 focus:ring-teal-500";

export function Input({ className = "", type, ...props }) {
  const [visible, setVisible] = useState(false);

  if (type === "password") {
    return (
      <div className="relative">
        <input
          type={visible ? "text" : "password"}
          className={`${fieldClasses} pr-11 ${className}`.trim()}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          title={visible ? "Hide password" : "Show password"}
          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ink-400 hover:text-navy-900 transition-colors cursor-pointer"
        >
          {visible ? (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          )}
        </button>
      </div>
    );
  }

  return <input type={type} className={`${fieldClasses} ${className}`.trim()} {...props} />;
}

export function Textarea({ className = "", ...props }) {
  return (
    <textarea
      className={`${fieldClasses} h-24 resize-none ${className}`.trim()}
      {...props}
    />
  );
}

export function Select({ children, className = "", ...props }) {
  return (
    <select className={`${fieldClasses} ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function FileUpload({ label = "Upload photo", hint, onChange, fileName }) {
  return (
    <label className="flex flex-col items-center justify-center gap-2 w-full border-[1.6px] border-dashed border-[#B9C8E6] bg-[#EDF3FC] rounded-md py-8 px-4 cursor-pointer text-center hover:bg-[#E4EDFB] transition-colors">
      <span className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-brand-600 shadow-sm text-lg">
        📷
      </span>
      <span className="text-sm font-bold text-ink-900">{fileName || label}</span>
      {hint && <span className="text-xs text-ink-400">{hint}</span>}
      <input
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0] || null;
          if (onChange) onChange(file);
          e.target.value = "";
        }}
      />
    </label>
  );
}
