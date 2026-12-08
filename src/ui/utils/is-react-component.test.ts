import { forwardRef } from 'react';
import { describe, expect, it } from 'vitest';
import { isReactComponent } from './is-react-component';

describe('isReactComponent', () => {
  it('recognizes function and forwardRef components', () => {
    expect(isReactComponent(() => null)).toBe(true);
    expect(
      isReactComponent(
        forwardRef(function Icon() {
          return null;
        }),
      ),
    ).toBe(true);
  });

  it('returns false without throwing for arrays, plain objects and null', () => {
    expect(isReactComponent([1, 2])).toBe(false);
    expect(isReactComponent({})).toBe(false);
    expect(isReactComponent(null)).toBe(false);
  });
});
