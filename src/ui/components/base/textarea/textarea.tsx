'use client';

import type { ReactNode } from 'react';
import type { TextFieldProps as AriaTextFieldProps } from 'react-aria-components';
import { TextArea as AriaTextArea, TextField as AriaTextField } from 'react-aria-components';
import { HintText } from '@/ui/components/base/input/hint-text';
import { Label } from '@/ui/components/base/input/label';
import { cx } from '@/ui/utils/cx';

/**
 * Multi-line text field in the style of `Input` (Untitled UI free has no textarea; same tokens, React Aria TextArea).
 * Used for the booking description (owner request 2026-12-20).
 */
export function TextArea({
  label,
  hint,
  placeholder,
  rows = 4,
  hideRequiredIndicator,
  className,
  ...props
}: AriaTextFieldProps & {
  label?: string;
  hint?: ReactNode;
  placeholder?: string;
  rows?: number;
  hideRequiredIndicator?: boolean;
}) {
  return (
    <AriaTextField
      aria-label={!label ? placeholder : undefined}
      {...props}
      className={cx('flex flex-col gap-1.5', className as string)}
    >
      {({ isRequired, isInvalid }) => (
        <>
          {label && (
            <Label isRequired={hideRequiredIndicator ? false : isRequired} isInvalid={isInvalid}>
              {label}
            </Label>
          )}
          <AriaTextArea
            rows={rows}
            placeholder={placeholder}
            className={({ isFocused, isDisabled }) =>
              cx(
                'w-full resize-y rounded-lg bg-primary px-3.5 py-3 text-md text-primary shadow-xs ring-1 ring-primary outline-hidden transition-shadow duration-100 ease-linear ring-inset placeholder:text-placeholder',
                isFocused && 'ring-2 ring-brand',
                isInvalid && 'ring-error_subtle',
                isInvalid && isFocused && 'ring-2 ring-error',
                isDisabled && 'cursor-not-allowed opacity-50',
              )
            }
          />
          {hint && <HintText isInvalid={isInvalid}>{hint}</HintText>}
        </>
      )}
    </AriaTextField>
  );
}
