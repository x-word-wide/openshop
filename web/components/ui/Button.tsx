import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import Link from "next/link";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "positive" | "brand" | "gold";
type Size = "sm" | "md" | "lg";

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-accent text-accent-ink shadow-[var(--glow-accent)] hover:brightness-105 hover:-translate-y-px active:translate-y-0",
  secondary:
    "border border-line bg-surface/85 text-ink shadow-[var(--shadow-card)] hover:border-accent/30 hover:bg-surface-2",
  ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger:
    "border border-negative/35 bg-negative/5 text-negative hover:border-negative/50 hover:bg-negative/10",
  positive:
    "border border-positive/35 bg-positive/5 text-positive hover:border-positive/50 hover:bg-positive/10",
  brand: "btn-brand",
  gold: "btn-gold",
};

const sizeClasses: Record<Size, string> = {
  sm: "h-8 gap-1.5 rounded-[10px] px-3 text-[13px]",
  md: "h-10 gap-2 rounded-xl px-4 text-sm",
  lg: "h-12 gap-2.5 rounded-[14px] px-6 text-[15px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

/// Primary action surface. One primary intent per screen; labels stay short on one line.
/// `brand` = BuyChat sunset gradient CTA. `gold` = Naija gold for rewards/FoodBarn.
/// Defaults to type="button" so controls inside forms never submit accidentally.
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = "primary",
      size = "md",
      className = "",
      type = "button",
      ...props
    },
    ref,
  ) => (
    <button
      ref={ref}
      type={type}
      className={`inline-flex select-none items-center justify-center whitespace-nowrap font-semibold tracking-[-0.01em] transition-all duration-200 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-45 disabled:saturate-50 ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  ),
);
Button.displayName = "Button";

/// A styled navigation link with Button visuals. Avoids nesting a <button> inside
/// an <a> (invalid HTML) and honours `disabled` so busy actions cannot navigate.
export function LinkButton({
  href,
  variant = "primary",
  size = "md",
  className = "",
  disabled = false,
  children,
  onClick,
  ...rest
}: Omit<ButtonProps, "type" | "disabled"> & {
  href: string;
  disabled?: boolean;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const classes = `inline-flex select-none items-center justify-center whitespace-nowrap font-semibold tracking-[-0.01em] transition-all duration-200 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/45 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${variantClasses[variant]} ${sizeClasses[size]} ${disabled ? "pointer-events-none opacity-45" : ""} ${className}`;
  if (disabled) {
    return <span aria-disabled="true" className={classes}>{children}</span>;
  }
  return (
    <Link
      href={href}
      onClick={onClick}
      className={classes}
      {...(rest as React.AnchorHTMLAttributes<HTMLAnchorElement>)}
    >
      {children}
    </Link>
  );
}

/// Compact icon-only button with an accessible label. Uses the same focus + press
/// behaviour as Button so header controls feel consistent.
export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
    children: ReactNode;
    variant?: "outline" | "ghost" | "solid";
  }
>(function IconButton(
  { label, children, variant = "outline", className = "", type = "button", ...props },
  ref,
) {
  const tone =
    variant === "ghost"
      ? "text-ink-2 hover:bg-surface-2 hover:text-ink"
      : variant === "solid"
        ? "bg-accent text-accent-ink shadow-[var(--glow-accent)] hover:brightness-105"
        : "border border-line bg-surface/80 text-ink-2 shadow-[var(--shadow-card)] hover:border-accent/25 hover:text-ink";
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-all duration-200 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-45 ${tone} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
});
