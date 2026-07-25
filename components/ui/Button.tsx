import { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export function Button({
  variant = "primary",
  className = "",
  children,
  ...props
}: ButtonProps) {
  const baseClasses =
    "rounded-xl px-6 py-3 font-semibold transition-colors duration-200";

  const variants = {
    primary:
      "bg-[#F47C20] text-white hover:bg-[#D9650A]",

    secondary:
      "border border-[#F47C20] bg-white text-[#F47C20] hover:bg-orange-50",
  };

  return (
    <button
      className={`${baseClasses} ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}