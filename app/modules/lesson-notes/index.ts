import { noteDraftState, type NoteDraftState } from "./lib/draft";

export type { NoteDraftState };

/**
 * What the Note editor shows for a draft: how long it is against the limit,
 * whether it differs from the saved Note, and whether Save may be pressed.
 */
export function describeNoteDraft(
  savedBody: string | null,
  draft: string
): NoteDraftState {
  return noteDraftState(savedBody, draft);
}
