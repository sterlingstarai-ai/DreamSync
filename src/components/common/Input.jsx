/**
 * Input 컴포넌트
 * 텍스트 입력 필드
 */
import { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/** @type {any} */
const Input = forwardRef(function Input(/** @type {any} */ props, ref) {
  const {
    label,
    error,
    hint,
    leftIcon: LeftIcon,
    rightIcon: RightIcon,
    type = 'text',
    className = '',
    containerClassName = '',
    ...rest
  } = props;
  const [showPassword, setShowPassword] = useState(false);
  const generatedId = useId();
  const isPassword = type === 'password';
  const inputType = isPassword ? (showPassword ? 'text' : 'password') : type;
  const inputId = rest.id || generatedId;
  const descriptionId = error || hint ? `${inputId}-description` : undefined;

  return (
    <div className={`space-y-1.5 ${containerClassName}`}>
      {label && (
        <label htmlFor={inputId} className="block text-sm font-semibold text-[var(--text-secondary)]">
          {label}
        </label>
      )}

      <div className="relative">
        {LeftIcon && (
          <div className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
            <LeftIcon className="w-5 h-5" />
          </div>
        )}

        <input
          ref={ref}
          id={inputId}
          type={inputType}
          aria-invalid={Boolean(error)}
          aria-describedby={descriptionId}
          className={`
            field-control w-full
            rounded-xl px-4 py-3 text-[var(--text-primary)]
            placeholder:text-[var(--text-muted)]
            disabled:opacity-50 disabled:cursor-not-allowed
            ${LeftIcon ? 'field-with-leading' : ''}
            ${RightIcon || isPassword ? 'field-with-trailing' : ''}
            ${error ? 'border-[var(--status-error)] focus:border-[var(--status-error)]' : ''}
            ${className}
          `}
          {...rest}
        />

        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-controls={inputId}
            aria-pressed={showPassword}
            aria-label={`${label || '비밀번호'} ${showPassword ? '숨기기' : '보기'}`}
            className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--text-secondary)]"
          >
            {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        )}

        {RightIcon && !isPassword && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
            <RightIcon className="w-5 h-5" />
          </div>
        )}
      </div>

      {error && (
        <p id={descriptionId} className="text-sm text-[var(--status-error)]">{error}</p>
      )}

      {hint && !error && (
        <p id={descriptionId} className="text-sm text-[var(--text-muted)]">{hint}</p>
      )}
    </div>
  );
});

/**
 * Textarea 컴포넌트
 */
/** @type {any} */
export const Textarea = forwardRef(function Textarea(/** @type {any} */ props, ref) {
  const {
    label,
    error,
    hint,
    rows = 4,
    className = '',
    containerClassName = '',
    ...rest
  } = props;
  const generatedId = useId();
  const inputId = rest.id || generatedId;
  const descriptionId = error || hint ? `${inputId}-description` : undefined;
  return (
    <div className={`space-y-1.5 ${containerClassName}`}>
      {label && (
        <label htmlFor={inputId} className="block text-sm font-semibold text-[var(--text-secondary)]">
          {label}
        </label>
      )}

      <textarea
        ref={ref}
        id={inputId}
        rows={rows}
        aria-invalid={Boolean(error)}
        aria-describedby={descriptionId}
        className={`
          field-control w-full
          rounded-xl px-4 py-3 text-[var(--text-primary)]
          placeholder:text-[var(--text-muted)]
          resize-none
          disabled:opacity-50 disabled:cursor-not-allowed
          ${error ? 'border-[var(--status-error)] focus:border-[var(--status-error)]' : ''}
          ${className}
        `}
        {...rest}
      />

      {error && (
        <p id={descriptionId} className="text-sm text-[var(--status-error)]">{error}</p>
      )}

      {hint && !error && (
        <p id={descriptionId} className="text-sm text-[var(--text-muted)]">{hint}</p>
      )}
    </div>
  );
});

export default Input;
