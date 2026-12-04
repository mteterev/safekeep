import type { ButtonHTMLAttributes, Ref } from 'react';

type Variant = 'default' | 'primary' | 'danger';

export function Button({ variant = 'default', className, ref, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; ref?: Ref<HTMLButtonElement> }) {
  const classes = [variant === 'default' ? '' : variant, className].filter(Boolean).join(' ');
  return <button ref={ref} className={classes || undefined} {...props} />;
}
