export type ManualGrade = { answerId: string; points: number };

/** Validates a complete grading submission and returns the awarded total. */
export function validateAndTotalGrades(expected: Map<string, number>, grades: ManualGrade[]): number {
  if (grades.length !== expected.size) throw new Error("Grade every short-answer question before saving.");
  const seen = new Set<string>();
  let total = 0;
  for (const grade of grades) {
    const maximum = expected.get(grade.answerId);
    if (maximum === undefined || seen.has(grade.answerId)) throw new Error("Invalid or duplicate answer grade.");
    if (!Number.isFinite(grade.points) || grade.points < 0 || grade.points > maximum) throw new Error("A grade is outside the available marks.");
    seen.add(grade.answerId);
    total += grade.points;
  }
  if (seen.size !== expected.size) throw new Error("Grade every short-answer question before saving.");
  return total;
}
