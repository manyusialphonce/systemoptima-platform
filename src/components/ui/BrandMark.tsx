import React from 'react';

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'w-5 h-5 rounded' : 'w-6 h-6 rounded-md';
  const icon = size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <span
      aria-hidden="true"
      className={`${box} bg-gradient-to-br from-blue-600 to-cyan-600 dark:from-blue-500 dark:to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-[0_1px_2px_rgba(37,99,235,0.35)]`}
    >
      <svg viewBox="0 0 16 16" className={`${icon} fill-none stroke-current stroke-[1.8]`}>
        <rect x="2.2" y="2.2" width="5" height="5" rx="1" />
        <rect x="8.8" y="8.8" width="5" height="5" rx="1" />
        <path d="M9 4.7h3.5V8M7 11.3H3.5V8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
