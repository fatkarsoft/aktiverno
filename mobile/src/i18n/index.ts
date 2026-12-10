// Select the active catalogue here when another locale is introduced.
import { tr } from './tr';

export const messages = tr;
const knownError = (code?: string) =>
  code && Object.hasOwn(messages.errors, code) ? messages.errors[code] : undefined;
export const errorMessage = (code?: string) => knownError(code) ?? messages.errors.generic!;
export const problemMessage = (problem?: { reason?: string; code?: string } | null) =>
  knownError(problem?.reason) ?? errorMessage(problem?.code);
