import { describe, it, expect } from "vitest";
import { describeNoteDraft } from "../index";
import { MAX_NOTE_LENGTH } from "~/lib/notes";

describe("describeNoteDraft", () => {
  it("cannot save an empty draft when there is no Note yet", () => {
    expect(describeNoteDraft(null, "")).toEqual({
      length: 0,
      max: MAX_NOTE_LENGTH,
      overLimit: false,
      unsaved: false,
      canSave: false,
    });
  });

  it("can save a new draft with text in it", () => {
    const state = describeNoteDraft(null, "Generics are like functions");
    expect(state.unsaved).toBe(true);
    expect(state.canSave).toBe(true);
    expect(state.length).toBe(27);
  });

  it("treats a draft equal to the saved Note as saved", () => {
    const state = describeNoteDraft("Same text", "Same text");
    expect(state.unsaved).toBe(false);
    expect(state.canSave).toBe(false);
  });

  it("ignores surrounding whitespace, as the server does", () => {
    const state = describeNoteDraft("Same text", "  Same text\n");
    expect(state.unsaved).toBe(false);
    expect(state.length).toBe(9);
  });

  it("can save an edit to the saved Note", () => {
    const state = describeNoteDraft("First thought", "Second thought");
    expect(state.unsaved).toBe(true);
    expect(state.canSave).toBe(true);
  });

  it("cannot save a whitespace-only draft over a saved Note", () => {
    const state = describeNoteDraft("Something", "   ");
    expect(state.unsaved).toBe(true);
    expect(state.canSave).toBe(false);
  });

  it("allows a draft exactly at the limit", () => {
    const state = describeNoteDraft(null, "a".repeat(MAX_NOTE_LENGTH));
    expect(state.overLimit).toBe(false);
    expect(state.canSave).toBe(true);
  });

  it("blocks a draft one character over the limit", () => {
    const state = describeNoteDraft(null, "a".repeat(MAX_NOTE_LENGTH + 1));
    expect(state.overLimit).toBe(true);
    expect(state.canSave).toBe(false);
    expect(state.length).toBe(MAX_NOTE_LENGTH + 1);
  });
});
