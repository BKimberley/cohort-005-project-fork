import { describe, it, expect, beforeEach, vi } from "vitest";
import * as schema from "~/db/schema";
import { LessonProgressStatus } from "~/db/schema";
import {
  calculateWatchProgress,
  getCourseWithDetails,
  getLastWatchPosition,
  getLessonById,
  getLessonProgress,
  getLessonProgressForCourse,
  getModuleById,
  getUserById,
  markLessonComplete,
  markLessonInProgress,
} from "../index.server";
import { addLesson, addModule, addWatchEvent, resetTestDb } from "./fixtures";

vi.mock("~/db", async () => {
  const { testDb } = await import("./fixtures");
  return {
    get db() {
      return testDb.current;
    },
  };
});

let base: ReturnType<typeof resetTestDb>;
let otherCourseLessonId: number;

beforeEach(() => {
  base = resetTestDb();
  const { id: _id, ...courseValues } = base.course;
  const otherCourse = base.db
    .insert(schema.courses)
    .values({ ...courseValues, slug: "other-course" })
    .returning()
    .get();
  const otherModule = addModule(otherCourse.id, "Elsewhere", 0);
  otherCourseLessonId = addLesson(otherModule.id, "Not this one", 0).id;
});

describe("getCourseWithDetails", () => {
  it("returns the course with its instructor, category and ordered curriculum", () => {
    const second = addModule(base.course.id, "Second", 1);
    const first = addModule(base.course.id, "First", 0);
    const b = addLesson(first.id, "B", 1);
    const a = addLesson(first.id, "A", 0);
    const c = addLesson(second.id, "C", 0);

    const course = getCourseWithDetails(base.course.id);

    expect(course).toMatchObject({
      id: base.course.id,
      instructorName: "Test Instructor",
      categoryName: "Programming",
    });
    expect(
      course?.modules.map((m) => [m.title, m.lessons.map((l) => l.id)])
    ).toEqual([
      ["First", [a.id, b.id]],
      ["Second", [c.id]],
    ]);
  });

  it("returns a course with no modules", () => {
    expect(getCourseWithDetails(base.course.id)?.modules).toEqual([]);
  });

  it("returns null for a course that does not exist", () => {
    expect(getCourseWithDetails(9999)).toBeNull();
  });
});

describe("lookups by id", () => {
  it("finds the lesson, module and user", () => {
    const mod = addModule(base.course.id, "Basics", 0);
    const lesson = addLesson(mod.id, "Types", 0);

    expect(getLessonById(lesson.id)?.title).toBe("Types");
    expect(getModuleById(mod.id)?.title).toBe("Basics");
    expect(getUserById(base.user.id)?.name).toBe("Test User");
  });
});

describe("lesson progress", () => {
  let lessonId: number;
  let otherLessonId: number;

  beforeEach(() => {
    const mod = addModule(base.course.id, "Basics", 0);
    lessonId = addLesson(mod.id, "Types", 0).id;
    otherLessonId = addLesson(mod.id, "Generics", 1).id;
  });

  it("starts a lesson in progress, then completes it", () => {
    markLessonInProgress(base.user.id, lessonId);
    expect(getLessonProgress(base.user.id, lessonId)?.status).toBe(
      LessonProgressStatus.InProgress
    );

    const done = markLessonComplete(base.user.id, lessonId);
    expect(done.status).toBe(LessonProgressStatus.Completed);
    expect(done.completedAt).not.toBeNull();
    expect(
      getLessonProgressForCourse(base.user.id, base.course.id)
    ).toHaveLength(1);
  });

  it("completes a lesson never started", () => {
    expect(markLessonComplete(base.user.id, lessonId).status).toBe(
      LessonProgressStatus.Completed
    );
  });

  it("does not move a completed lesson back to in progress", () => {
    markLessonComplete(base.user.id, lessonId);
    expect(markLessonInProgress(base.user.id, lessonId).status).toBe(
      LessonProgressStatus.Completed
    );
  });

  it("moves a not-started row on to in progress", () => {
    markLessonInProgress(base.user.id, lessonId);
    expect(markLessonInProgress(base.user.id, lessonId).status).toBe(
      LessonProgressStatus.InProgress
    );
  });

  it("lists only this Student's progress in this course", () => {
    markLessonComplete(base.user.id, lessonId);
    markLessonInProgress(base.user.id, otherLessonId);
    markLessonComplete(base.instructor.id, lessonId);
    markLessonComplete(base.user.id, otherCourseLessonId);

    const rows = getLessonProgressForCourse(base.user.id, base.course.id);

    expect(rows.map((r) => r.lessonId).sort()).toEqual(
      [lessonId, otherLessonId].sort()
    );
  });

  it("is empty for a course with no modules or no lessons", () => {
    markLessonComplete(base.user.id, otherCourseLessonId);
    expect(getLessonProgressForCourse(base.user.id, 9999)).toEqual([]);
    const { id: _id, ...courseValues } = base.course;
    const emptyCourse = base.db
      .insert(schema.courses)
      .values({ ...courseValues, slug: "empty" })
      .returning()
      .get();
    addModule(emptyCourse.id, "Nothing yet", 0);
    expect(getLessonProgressForCourse(base.user.id, emptyCourse.id)).toEqual(
      []
    );
  });
});

describe("watching", () => {
  let lessonId: number;

  beforeEach(() => {
    const mod = addModule(base.course.id, "Basics", 0);
    lessonId = addLesson(mod.id, "Types", 0).id;
  });

  it("resumes from the latest position, or the start", () => {
    expect(getLastWatchPosition(base.user.id, lessonId)).toBe(0);
    addWatchEvent(base.user.id, lessonId, 30);
    expect(getLastWatchPosition(base.user.id, lessonId)).toBe(30);
  });

  it("reports the furthest point reached as a capped percentage", () => {
    expect(calculateWatchProgress(base.user.id, lessonId, 200)).toBe(0);
    addWatchEvent(base.user.id, lessonId, 50);
    addWatchEvent(base.user.id, lessonId, 25);
    expect(calculateWatchProgress(base.user.id, lessonId, 200)).toBe(25);
    addWatchEvent(base.user.id, lessonId, 999);
    expect(calculateWatchProgress(base.user.id, lessonId, 200)).toBe(100);
  });

  it("is zero for a video with no length", () => {
    addWatchEvent(base.user.id, lessonId, 50);
    expect(calculateWatchProgress(base.user.id, lessonId, 0)).toBe(0);
  });
});
