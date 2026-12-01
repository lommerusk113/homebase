// The board's two views: Work and Issues (logic: web/src/lib/issues.ts; the tab itself the Issues island). Narrow windows (≤ 900px: phones) switch them with the bottom bar (app.js showPane) and the
// choice survives reloads; wider ones always show Work, and Issues is the milestone modal (the MilestoneModal island sets
// hooks.showMilestone / hooks.milestoneOpen). 1 and 2 pick one, t swaps (keys.js).
import { $, store, hooks } from './core.js';

export const narrow = () => matchMedia('(max-width: 900px)').matches;
/** @param {string | null} tab */
export function showTab(tab) {
    tab = tab === 'issues' ? tab : 'work';
    if (!narrow()) {
        hooks.showMilestone?.(tab === 'issues');
        return;
    }
    store.set('tab', tab);
    $('masters').hidden = tab !== 'work';
    $('issues').hidden = tab !== 'issues';
}
export const activeTab = () => (narrow() ? ($('issues').hidden ? 'work' : 'issues') : hooks.milestoneOpen?.() ? 'issues' : 'work');

// Esc in the Issues tab folds the open card (the Issues island, useIssues); false when there was none.
export const collapseIssue = () => hooks.collapseIssue?.() ?? false;
