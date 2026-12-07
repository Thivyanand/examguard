import { describe, expect, it } from "vitest";
import { validateAndTotalGrades } from "@/lib/exam/grading";

describe("manual grade validation", () => {
  const expected = new Map([["answer-a", 5], ["answer-b", 2.5]]);

  it("accepts complete partial-credit marks and totals them", () => {
    expect(validateAndTotalGrades(expected, [
      { answerId: "answer-a", points: 3.5 },
      { answerId: "answer-b", points: 2 }
    ])).toBe(5.5);
  });

  it("accepts an explicit zero for an unanswered response", () => {
    expect(validateAndTotalGrades(expected, [
      { answerId: "answer-a", points: 0 },
      { answerId: "answer-b", points: 2.5 }
    ])).toBe(2.5);
  });

  it("rejects missing or duplicate grades", () => {
    expect(() => validateAndTotalGrades(expected, [{ answerId: "answer-a", points: 1 }])).toThrow(/every short-answer/);
    expect(() => validateAndTotalGrades(expected, [
      { answerId: "answer-a", points: 1 }, { answerId: "answer-a", points: 2 }
    ])).toThrow(/duplicate/);
  });

  it.each([-0.01, 5.01, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid mark %s", points => {
    expect(() => validateAndTotalGrades(expected, [
      { answerId: "answer-a", points }, { answerId: "answer-b", points: 0 }
    ])).toThrow(/outside the available marks/);
  });

  it("rejects an answer ID outside the attempt", () => {
    expect(() => validateAndTotalGrades(expected, [
      { answerId: "foreign-answer", points: 1 }, { answerId: "answer-b", points: 1 }
    ])).toThrow(/Invalid or duplicate/);
  });
});
