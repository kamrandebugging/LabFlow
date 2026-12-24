export const STEPS = ["code", "password", "totp", "recovery", "done"] as const;

export type EnrollStep = (typeof STEPS)[number];
