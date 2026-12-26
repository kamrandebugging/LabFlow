import type { DiagnosticTest } from "../types";

/* What has been typed so far in the two "new" popups. The screens hold these,
   so closing a popup by mistake does not lose the work. */

export interface TestDraft {
  name: string;
  code: string;
  /** Null until chosen, so the department being looked at is suggested. */
  department: string | null;
  newDepartment: string;
  unit: string;
  price: string;
}

export const EMPTY_TEST_DRAFT: TestDraft = {
  name: "",
  code: "",
  department: null,
  newDepartment: "",
  unit: "",
  price: "",
};

export function draftFromTest(test: DiagnosticTest): TestDraft {
  return {
    name: test.name,
    code: test.code,
    department: test.category ?? "",
    newDepartment: "",
    unit: test.unit ?? "",
    price: test.price ?? "",
  };
}

export interface PanelDraft {
  name: string;
  code: string;
  price: string;
  /** In the order they were picked. */
  testIds: string[];
}

export const EMPTY_PANEL_DRAFT: PanelDraft = {
  name: "",
  code: "",
  price: "",
  testIds: [],
};
