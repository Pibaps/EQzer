import React from 'react';

interface EqzerLogoProps {
  size?: number;
  className?: string;
}

/**
 * Unified EQzer vector logotype matching the Windows desktop icon (.ico) and favicon.
 */
export const EqzerLogo: React.FC<EqzerLogoProps> = React.memo(({ size = 24, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className={className}
  >
    <rect width="32" height="32" rx="7" fill="#1f5c47" />
    <rect
      x="4"
      y="4"
      width="24"
      height="24"
      rx="4.5"
      fill="#141916"
      stroke="#2b352f"
      strokeWidth="1"
    />
    <line
      x1="6.5"
      y1="16.5"
      x2="25.5"
      y2="16.5"
      stroke="#8ea396"
      strokeOpacity="0.35"
      strokeWidth="1"
    />
    <path
      d="M7 18.5C9.6 12.2 12.2 12.2 15 19C17.8 24 20.6 23.2 25 12"
      stroke="#6be5a6"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="10.8" cy="14" r="1.9" fill="#f4f1ea" stroke="#6be5a6" strokeWidth="1.2" />
    <circle cx="16.4" cy="20.4" r="1.9" fill="#f4f1ea" stroke="#6be5a6" strokeWidth="1.2" />
    <circle cx="22.8" cy="14.5" r="1.9" fill="#f4f1ea" stroke="#6be5a6" strokeWidth="1.2" />
  </svg>
));

EqzerLogo.displayName = 'EqzerLogo';
