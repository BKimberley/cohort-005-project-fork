import { createTestDb, seedBaseData, type TestDb } from "~/test/setup";
import * as schema from "~/db/schema";
import { QuestionType } from "~/db/schema";

/**
 * The module reads the app's `db` singleton, so each test file mocks `~/db`
 * to return `testDb.current`, and `resetTestDb` swaps in a fresh one.
 * Rows are inserted directly: the Lesson page only reads courses, lessons and
 * quizzes, and no module owns writing them yet.
 */
export const testDb: { current: TestDb | null } = { current: null };

export function resetTestDb() {
  const db = createTestDb();
  testDb.current = db;
  return { db, ...seedBaseData(db) };
}

function db() {
  if (!testDb.current) throw new Error("call resetTestDb first");
  return testDb.current;
}

export function addModule(courseId: number, title: string, position: number) {
  return db()
    .insert(schema.modules)
    .values({ courseId, title, position })
    .returning()
    .get();
}

export function addLesson(moduleId: number, title: string, position: number) {
  return db()
    .insert(schema.lessons)
    .values({ moduleId, title, position })
    .returning()
    .get();
}

type QuestionFixture = {
  type: QuestionType;
  options: Array<{ text: string; correct: boolean }>;
};

export function addQuiz(lessonId: number, questions: QuestionFixture[]) {
  const quiz = db()
    .insert(schema.quizzes)
    .values({ lessonId, title: "Check yourself", passingScore: 0.7 })
    .returning()
    .get();
  const added = questions.map((question, position) => {
    const row = db()
      .insert(schema.quizQuestions)
      .values({
        quizId: quiz.id,
        questionText: `Question ${position + 1}`,
        questionType: question.type,
        position,
      })
      .returning()
      .get();
    const options = question.options.map((option) =>
      db()
        .insert(schema.quizOptions)
        .values({
          questionId: row.id,
          optionText: option.text,
          isCorrect: option.correct,
        })
        .returning()
        .get()
    );
    return { ...row, options };
  });
  return { quiz, questions: added };
}

export function addWatchEvent(
  userId: number,
  lessonId: number,
  positionSeconds: number
) {
  db()
    .insert(schema.videoWatchEvents)
    .values({ userId, lessonId, eventType: "progress", positionSeconds })
    .run();
}
