import type { ButtonHTMLAttributes, ReactNode } from 'react';
import styles from './button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost';

interface ButtonStyleOptions {
  variant?: ButtonVariant;
  size?: 'regular' | 'large' | 'icon';
}

// Clases del botón, para usarlas también en enlaces con aspecto de botón.
export function buttonClass(
  { variant = 'secondary', size = 'regular' }: ButtonStyleOptions = {},
  extra?: string,
): string {
  return [
    styles.button,
    styles[variant],
    size === 'large' ? styles.large : '',
    size === 'icon' ? styles.icon : '',
    extra ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function Button({
  variant,
  size,
  busy = false,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonStyleOptions & { busy?: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      className={buttonClass({ variant, size }, className)}
      aria-busy={busy || undefined}
      disabled={busy || rest.disabled}
      {...rest}
    >
      {children}
    </button>
  );
}
