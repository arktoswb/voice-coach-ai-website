import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "cancel" | "danger";

/** The shared form button. Margins are the caller's; this sets only the box. */
export function Button({
  variant = "primary",
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={`btn btn--${variant}${className ? ` ${className}` : ""}`} {...rest} />;
}

/** A round icon button, such as a window's close button. */
export function IconButton({ label, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`icon-btn${className ? ` ${className}` : ""}`}
      {...rest}
    />
  );
}
