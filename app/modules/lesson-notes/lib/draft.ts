import { MAX_NOTE_LENGTH } from "~/lib/notes";

export type NoteDraftState = {
  length: number;
  max: number;
  overLimit: boolean;
  unsaved: boolean;
  canSave: boolean;
};

export function noteDraftState(
  savedBody: string | null,
  draft: string
): NoteDraftState {
  // The server trims before it measures and stores, so the editor does too:
  // trailing whitespace is neither a change nor a character over the limit.
  // A saved body was trimmed on the way in, so it compares as it is.
  const trimmed = draft.trim();
  const overLimit = trimmed.length > MAX_NOTE_LENGTH;
  const unsaved = trimmed !== (savedBody ?? "");
  return {
    length: trimmed.length,
    max: MAX_NOTE_LENGTH,
    overLimit,
    unsaved,
    canSave: unsaved && !overLimit && trimmed.length > 0,
  };
}
