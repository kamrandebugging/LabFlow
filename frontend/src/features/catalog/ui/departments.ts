import type { DiagnosticTest } from "../types";
import type { Translate } from "./rangeModel";

/** Offered when adding a test, after the departments the lab already uses. */
const COMMON_DEPARTMENTS = [
  "Hematology",
  "Biochemistry",
  "Immunology",
  "Microbiology",
  "Histopathology",
  "Molecular",
] as const;

/** British and American spellings are one department to a lab. */
const SAME_AS: Record<string, string> = {
  haematology: "hematology",
  "molecular biology": "molecular",
};

const plain = (name: string): string => name.trim().toLowerCase();
const identity = (name: string): string => SAME_AS[plain(name)] ?? plain(name);

export const isSameDepartment = (a: string | null, b: string | null): boolean =>
  plain(a ?? "") === plain(b ?? "");

/** The lab's own name for it, translated when it is one we know. */
export function departmentLabel(category: string | null, t: Translate): string {
  if (!category?.trim()) return t("settings:catalog.no_department");
  const slug = plain(category).replace(/[^a-z]+/g, "_");
  return t(`settings:catalog.categories.${slug}`, { defaultValue: category });
}

export interface DepartmentGroup {
  /** The name as the lab saved it; null when a test has no department. */
  category: string | null;
  tests: DiagnosticTest[];
}

/** Departments A to Z, tests by name; tests without a department come last. */
export function groupByDepartment(tests: DiagnosticTest[]): DepartmentGroup[] {
  const groups = new Map<string, DepartmentGroup>();
  for (const test of tests) {
    const category = test.category?.trim() || null;
    const key = plain(category ?? "");
    const group = groups.get(key) ?? { category, tests: [] };
    group.tests.push(test);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    group.tests.sort((a, b) => a.name.localeCompare(b.name));
  }
  return [...groups.values()].sort((a, b) => {
    if (a.category === null) return 1;
    if (b.category === null) return -1;
    return a.category.localeCompare(b.category);
  });
}

export function departmentChoices(tests: DiagnosticTest[]): {
  own: string[];
  common: string[];
} {
  const own = groupByDepartment(tests)
    .map((group) => group.category)
    .filter((category): category is string => category !== null);
  const taken = new Set(own.map(identity));
  return {
    own,
    common: COMMON_DEPARTMENTS.filter((name) => !taken.has(identity(name))),
  };
}
