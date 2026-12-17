export interface LifeTransferCategoryFlags {
  goals: boolean;
  health: boolean;
  plans: boolean;
  series: boolean;
  states: boolean;
}

export function hasSelectedLifeTransferCategories(selected: LifeTransferCategoryFlags,
  available?: LifeTransferCategoryFlags): boolean {
  return (selected.goals && (available === undefined || available.goals)) ||
    (selected.health && (available === undefined || available.health)) ||
    (selected.plans && (available === undefined || available.plans)) ||
    (selected.series && (available === undefined || available.series)) ||
    (selected.states && (available === undefined || available.states));
}

export function canProceedWithLifeTransfer(selectionAvailable: boolean, hasPendingFile: boolean, hasPreview: boolean,
  stale: boolean, goalReplacementRequired: boolean, goalReplacementConfirmed: boolean): boolean {
  if (stale) { return hasPendingFile; }
  if (!selectionAvailable) { return false; }
  if (!hasPendingFile) { return true; }
  return hasPreview && (!goalReplacementRequired || goalReplacementConfirmed);
}
