import type { InputHTMLAttributes } from 'react';
import styles from './field.module.css';

// Campo con etiqueta visible siempre (no solo placeholder).
export function Field({ label, id, ...rest }: { label: string; id: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input className={styles.input} id={id} name={id} {...rest} />
    </div>
  );
}
