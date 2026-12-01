import { describe, it, expect, beforeEach, vi } from "vitest";
import { createComment, deleteComment } from "~/lib/comments.server";
import { fakeNotifications } from "~/lib/notifications.fake.server";
import * as schema from "~/db/schema";
import { getCommentById, getLessonThread, renderThread } from "../index.server";
import { addLesson, addModule, resetTestDb } from "./fixtures";
import type { TestDb } from "~/test/setup";

vi.mock("~/db", async () => {
  const { testDb } = await import("./fixtures");
  return {
    get db() {
      return testDb.current;
    },
  };
});

const NOW = new Date(2026, 9, 6, 12, 0, 0);

let db: TestDb;
let studentId: number;
let instructorId: number;
let adminId: number;
let lessonId: number;

beforeEach(() => {
  const base = resetTestDb();
  db = base.db;
  studentId = base.user.id;
  instructorId = base.instructor.id;
  adminId = db
    .insert(schema.users)
    .values({
      name: "Pat Admin",
      email: "admin@example.com",
      role: schema.UserRole.Admin,
    })
    .returning()
    .get().id;
  const mod = addModule(base.course.id, "Basics", 0);
  lessonId = addLesson(mod.id, "Types", 0).id;
});

async function post(authorId: number, body: string, parentId?: number) {
  const result = await createComment(
    db,
    authorId,
    lessonId,
    parentId ?? null,
    body,
    NOW,
    fakeNotifications()
  );
  if (!result.ok) throw new Error(result.error);
  return result.comment.id;
}

async function remove(commentId: number, userId: number) {
  await deleteComment(db, commentId, userId, false, NOW, fakeNotifications());
}

describe("getLessonThread", () => {
  it("nests replies under their question", async () => {
    const question = await post(studentId, "How do generics work?");
    const reply = await post(
      instructorId,
      "Like functions for types.",
      question
    );

    const thread = getLessonThread(lessonId);

    expect(thread).toHaveLength(1);
    expect(thread[0]).toMatchObject({
      id: question,
      body: "How do generics work?",
      deleted: false,
      editedAt: null,
    });
    expect(thread[0].replies.map((r) => r.id)).toEqual([reply]);
    expect(thread[0].replies[0].replies).toEqual([]);
  });

  it("badges the course's instructor and platform admins", async () => {
    const question = await post(studentId, "Question");
    await post(instructorId, "Instructor answer", question);
    await post(adminId, "Admin answer", question);

    const [{ author, replies }] = getLessonThread(lessonId);

    expect(author).toMatchObject({
      id: studentId,
      name: "Test User",
      isInstructor: false,
      isPlatformAdmin: false,
    });
    expect(replies.map((r) => r.author)).toMatchObject([
      { id: instructorId, isInstructor: true, isPlatformAdmin: false },
      { id: adminId, isInstructor: false, isPlatformAdmin: true },
    ]);
  });

  it("keeps a deleted question that has replies, with its body blanked", async () => {
    const question = await post(studentId, "Secret question");
    await post(instructorId, "Answer", question);
    await remove(question, studentId);

    const [shown] = getLessonThread(lessonId);

    expect(shown).toMatchObject({ id: question, deleted: true, body: "" });
    expect(shown.editedAt).toBeNull();
    expect(shown.replies).toHaveLength(1);
  });

  it("drops a deleted question with no replies, and deleted replies", async () => {
    const lonely = await post(studentId, "Never mind");
    await remove(lonely, studentId);
    const question = await post(studentId, "Still here");
    const reply = await post(studentId, "Oops", question);
    await remove(reply, studentId);

    const thread = getLessonThread(lessonId);

    expect(thread.map((c) => c.id)).toEqual([question]);
    expect(thread[0].replies).toEqual([]);
  });

  it("is empty for a lesson that does not exist", () => {
    expect(getLessonThread(9999)).toEqual([]);
  });
});

describe("renderThread", () => {
  it("renders bodies to HTML, and nothing for a deleted one", async () => {
    const question = await post(studentId, "**bold**");
    await post(instructorId, "*reply*", question);
    const deleted = await post(studentId, "gone");
    await post(instructorId, "kept", deleted);
    await remove(deleted, studentId);

    const [first, second] = await renderThread(getLessonThread(lessonId));

    expect(first.bodyHtml).toContain("<strong>bold</strong>");
    expect(first.replies[0].bodyHtml).toContain("<em>reply</em>");
    expect(second.bodyHtml).toBe("");
  });
});

describe("getCommentById", () => {
  it("finds a comment", async () => {
    const id = await post(studentId, "Hello");
    expect(getCommentById(id)?.body).toBe("Hello");
    expect(getCommentById(9999)).toBeUndefined();
  });
});
