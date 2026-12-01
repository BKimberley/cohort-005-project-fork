import { describe, it, expect, beforeEach, vi } from "vitest";
import { QuestionType } from "~/db/schema";
import {
  computeResult,
  getBestAttempt,
  getQuizById,
  getQuizByLessonId,
  getQuizWithQuestions,
} from "../index.server";
import { addLesson, addModule, addQuiz, resetTestDb, testDb } from "./fixtures";

vi.mock("~/db", async () => {
  const { testDb } = await import("./fixtures");
  return {
    get db() {
      return testDb.current;
    },
  };
});

const multipleChoice = {
  type: QuestionType.MultipleChoice,
  options: [
    { text: "wrong", correct: false },
    { text: "right", correct: true },
  ],
};
const trueFalse = {
  type: QuestionType.TrueFalse,
  options: [
    { text: "True", correct: true },
    { text: "False", correct: false },
  ],
};

let studentId: number;
let lessonId: number;

beforeEach(() => {
  const base = resetTestDb();
  studentId = base.user.id;
  const mod = addModule(base.course.id, "Basics", 0);
  lessonId = addLesson(mod.id, "Types", 0).id;
});

function quizOf(...questions: (typeof multipleChoice)[]) {
  return addQuiz(lessonId, questions);
}

function correct(q: { options: Array<{ id: number; isCorrect: boolean }> }) {
  return q.options.find((o) => o.isCorrect)?.id ?? -1;
}

function wrong(q: { options: Array<{ id: number; isCorrect: boolean }> }) {
  return q.options.find((o) => !o.isCorrect)?.id ?? -1;
}

describe("computeResult", () => {
  it("passes with an A when every answer is right", () => {
    const { quiz, questions } = quizOf(multipleChoice, trueFalse, trueFalse);
    const answers = Object.fromEntries(
      questions.map((q) => [q.id, correct(q)])
    );

    const result = computeResult(studentId, quiz.id, answers);

    expect(result).toMatchObject({
      score: 1,
      passed: true,
      grade: "A",
      totalCorrect: 3,
      totalQuestions: 3,
    });
  });

  it("reports each question with the option chosen and the right one", () => {
    const { quiz, questions } = quizOf(multipleChoice, trueFalse);
    const [mc, tf] = questions;

    const result = computeResult(studentId, quiz.id, {
      [mc.id]: wrong(mc),
      [tf.id]: correct(tf),
    });

    expect(result?.questionResults).toEqual([
      {
        questionId: mc.id,
        correct: false,
        selectedOptionId: wrong(mc),
        correctOptionId: correct(mc),
      },
      {
        questionId: tf.id,
        correct: true,
        selectedOptionId: correct(tf),
        correctOptionId: correct(tf),
      },
    ]);
  });

  it("marks an unanswered question wrong without revealing the answer", () => {
    const { quiz, questions } = quizOf(multipleChoice);

    const result = computeResult(studentId, quiz.id, {});

    expect(result?.questionResults).toEqual([
      {
        questionId: questions[0].id,
        correct: false,
        selectedOptionId: null,
        correctOptionId: null,
      },
    ]);
    expect(result).toMatchObject({ score: 0, passed: false, grade: "F" });
  });

  it("fails two out of three, since passing needs more than 70%", () => {
    const { quiz, questions } = quizOf(trueFalse, trueFalse, trueFalse);
    const [a, b, c] = questions;

    const result = computeResult(studentId, quiz.id, {
      [a.id]: correct(a),
      [b.id]: correct(b),
      [c.id]: wrong(c),
    });

    expect(result).toMatchObject({ passed: false, grade: "D" });
    expect(result?.score).toBeCloseTo(2 / 3);
  });

  it("records the attempt, which becomes the best attempt", () => {
    const { quiz, questions } = quizOf(trueFalse);

    const result = computeResult(studentId, quiz.id, {
      [questions[0].id]: correct(questions[0]),
    });

    expect(getBestAttempt(studentId, quiz.id)).toMatchObject({
      id: result?.attemptId,
      score: 1,
      passed: true,
    });
  });

  it("stores only the questions the Student answered", () => {
    const { quiz, questions } = quizOf(trueFalse, trueFalse);

    const result = computeResult(studentId, quiz.id, {
      [questions[0].id]: wrong(questions[0]),
    });

    const answers = testDb.current?.query.quizAnswers.findMany().sync();
    expect(answers).toEqual([
      expect.objectContaining({
        attemptId: result?.attemptId,
        questionId: questions[0].id,
        selectedOptionId: wrong(questions[0]),
      }),
    ]);
  });

  it("returns null for a quiz that does not exist", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(computeResult(studentId, 9999, {})).toBeNull();
  });
});

describe("grading at the boundaries", () => {
  it.each([
    [9, "A", true],
    [8, "B", true],
    [7, "C", false],
    [6, "D", false],
    [5, "F", false],
  ])("%i out of 10 earns %s (passed: %s)", (right, grade, passed) => {
    const { quiz, questions } = quizOf(...Array(10).fill(trueFalse));
    const answers = Object.fromEntries(
      questions.map((q, i) => [q.id, i < right ? correct(q) : wrong(q)])
    );

    expect(computeResult(studentId, quiz.id, answers)).toMatchObject({
      grade,
      passed,
    });
  });
});

describe("getBestAttempt", () => {
  it("picks the highest score", () => {
    const { quiz, questions } = quizOf(trueFalse, trueFalse);
    const [a, b] = questions;
    computeResult(studentId, quiz.id, { [a.id]: correct(a) });
    computeResult(studentId, quiz.id, {
      [a.id]: correct(a),
      [b.id]: correct(b),
    });
    computeResult(studentId, quiz.id, {});

    expect(getBestAttempt(studentId, quiz.id)?.score).toBe(1);
  });
});

describe("getQuizWithQuestions", () => {
  it("returns the lesson's quiz with its questions in order", () => {
    const { quiz, questions } = quizOf(multipleChoice, trueFalse);

    expect(getQuizByLessonId(lessonId)?.id).toBe(quiz.id);
    const loaded = getQuizWithQuestions(quiz.id);
    expect(loaded?.questions.map((q) => q.id)).toEqual(
      questions.map((q) => q.id)
    );
    expect(loaded?.questions[0].options).toHaveLength(2);
  });

  it("returns null for a quiz that does not exist", () => {
    expect(getQuizWithQuestions(9999)).toBeNull();
  });
});

describe("getQuizById", () => {
  it("returns the quiz with the lesson it belongs to", () => {
    const { quiz } = quizOf(multipleChoice);

    expect(getQuizById(quiz.id)?.lessonId).toBe(lessonId);
  });

  it("returns undefined for a quiz that does not exist", () => {
    expect(getQuizById(9999)).toBeUndefined();
  });
});
