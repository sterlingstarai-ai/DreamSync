/**
 * Button 컴포넌트
 * 다양한 variant와 size 지원
 */
import { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Capacitor } from '@capacitor/core';

const variants = {
  primary: 'button-primary',
  secondary: 'button-secondary',
  ghost: 'button-ghost bg-transparent',
  danger: 'button-danger',
  success: 'button-success',
};

const sizes = {
  sm: 'px-3 py-2 text-sm rounded-[0.75rem]',
  md: 'px-4 py-2.5 text-base rounded-[0.875rem]',
  lg: 'px-6 py-3 text-base rounded-[1rem]',
  icon: 'p-2.5 rounded-[0.875rem]',
};

/**
 * 햅틱 피드백 실행
 */
async function triggerHaptic() {
  if (Capacitor.isNativePlatform()) {
    try {
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // 햅틱 실패 무시
    }
  }
}

/** @type {any} */
const Button = forwardRef(function Button(/** @type {any} */ props, ref) {
  const {
    children,
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    fullWidth = false,
    haptic = true,
    className = '',
    type = 'button',
    onClick,
    ...rest
  } = props;
  const handleClick = (e) => {
    if (disabled || loading) return;

    if (haptic) {
      void triggerHaptic();
    }

    onClick?.(e);
  };

  return (
    <button
      ref={ref}
      type={type}
      className={`
        button-base inline-flex items-center justify-center gap-2
        font-semibold
        disabled:opacity-50 disabled:cursor-not-allowed
        ${variants[variant]}
        ${sizes[size]}
        ${fullWidth ? 'w-full' : ''}
        ${className}
      `}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={handleClick}
      {...rest}
    >
      {loading && (
        <Loader2 className="w-4 h-4 animate-spin" />
      )}
      {children}
    </button>
  );
});

export default Button;
