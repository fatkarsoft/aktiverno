'use client';

import { createContext, useContext } from 'react';

/** Translated texts used inside copied Untitled UI components (which do not depend on next-intl themselves). */
export type UiText = { togglePasswordVisibility: string };

const UiTextContext = createContext<UiText>({ togglePasswordVisibility: 'Toggle password visibility' });

export const UiTextProvider = UiTextContext.Provider;
export const useUiText = () => useContext(UiTextContext);
