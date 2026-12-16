// Curated metadata, honest limitations, and explicit visual-review tracking for
// all 102 Idea A UI references parsed from EchoLens-Idea-A-UI-Reference/UX-Flow.md.

export const FEATURE_GROUPS = [
  'Public & Access',
  'Today & Portfolio',
  'Onboarding & Sources',
  'Problems',
  'Case Detail',
  'Plan & Learned',
  'Settings',
  'Overlays & Menus',
  'Guided Tour',
];

// Only keys actually visually inspected against their original reference during
// this review pass are listed here. All other captured states remain labeled
// "Captured (Automated Only)" so coverage is never overstated.
export const VISUALLY_REVIEWED = new Set([
  'D01', 'D12', 'D30', 'D47', 'D57', 'D79', 'M01', 'M12', 'M80',
]);

export const GLOBAL_LIMITATIONS = [
  { id: 'D72-D73', text: 'Onboarding progress (D72) and first-results ready (D73) use scoped local fixture simulation with actual local sample counts; no external collection runs.' },
  { id: 'M80', text: 'Mobile exhibit sheet (M80) displays matching negative reviews and cited crash issue evidence, not live device telemetry.' },
  { id: 'D55', text: 'Confidence calibration thresholds (D55) are read-only reference displays of current calibration.' },
  { id: 'D71', text: 'Unavailable share link (D71) exercises a real HTTP 404 from the local backend; 410/429/503/network states are verified in regression.mjs.' },
  { id: 'Ask Sample', text: 'Ask screen and drawer (D40, M40, D63) display cited local sample answers in guest demo mode without external LLM calls.' },
  { id: 'Trackers', text: 'External issue trackers and integrations (D54, D65, D69) are unconnected in local preview; no external tickets or exports are posted.' },
  { id: 'Local Posting', text: 'Customer reply queue (D79, D38, M38) is draft-only; tone controls apply to English templates only, CSV export is client-side, and the manual posted checklist is local-only and resets when leaving the queue.' },
];

const TITLES = {
  1: 'Landing Page',
  2: 'Sign In',
  3: 'Forgot Password',
  4: 'Request Access',
  5: 'First Admin Signup',
  6: 'Reset Password (Valid Link)',
  7: 'Reset Password (Missing Token)',
  8: 'Privacy Policy',
  9: 'Terms of Service',
  10: 'Security & Contact',
  11: 'Guest Demo Banner (Today)',
  12: 'Today Dashboard',
  13: 'All Products Portfolio',
  14: 'Onboarding · Connect Stores',
  15: 'Onboarding · Connect GitHub',
  16: 'Onboarding · Other Sources',
  17: 'Sources · Connect Modal',
  18: 'Sources · Import CSV Upload',
  19: 'Onboarding · Missing Sources Validation',
  20: 'Problems · All',
  21: 'Problems · Confirmed',
  22: 'Problems · Hunches',
  23: 'Problems · Requests',
  24: 'Problems · Watching',
  25: 'Problems · Fixed',
  26: 'Problems · Filter Modal',
  27: 'Problems · Save View Modal',
  28: 'Problems · New Investigation Modal',
  29: 'Problems · Guided Example Case',
  30: 'Case #1 · Finding',
  31: 'Case #1 · Trace',
  32: 'Case #1 · Evidence',
  33: 'Case #1 · Engineering',
  34: 'Case #1 · Discussion',
  35: 'Case #5 · History Ledger',
  36: 'Case #13 · Uncertain Finding',
  37: 'Case #2 · Fix Under Watch',
  38: 'Case #5 · Verified Fix',
  40: 'Ask · Cited Demo Answer',
  41: 'Plan · Bugs',
  42: 'Learned · Verified Fixes',
  43: 'Learned · Verified Fix History',
  44: 'Feedback Sources',
  45: 'Plan · Feature Requests',
  46: 'Plan · Everything',
  47: 'Learned · Team Rules',
  48: 'Learned · Accuracy Calibration',
  49: 'Learned · Honesty Checks',
  50: 'Settings · General & Limits',
  51: 'Settings · Costs & Budget',
  52: 'Settings · Sensitivity',
  53: 'Settings · Honesty',
  54: 'Settings · Integrations',
  55: 'Settings · Calibration',
  56: 'Settings · Account',
  57: 'Settings · Team & Roles',
  60: 'Workspace Menu',
  61: 'Product Switcher',
  62: 'Create New Menu',
  63: 'Ask Drawer',
  64: 'Mark Fix Shipped Modal',
  65: 'Engineering Handoff Modal',
  66: 'Challenge Finding Modal',
  67: 'Disagree & Record Correction Modal',
  68: 'Delete Product Confirmation Modal',
  69: 'Export Capacity Plan Modal',
  70: 'Public Shared Finding Brief',
  71: 'Public Unavailable Share Link',
  72: 'Onboarding · Reading Initial Feedback',
  73: 'Onboarding · First Results Ready',
  74: 'Guided Tour · Step 1 of 4',
  75: 'Guided Tour · Step 2 of 4',
  76: 'Guided Tour · Step 3 of 4',
  77: 'Guided Tour · Step 4 of 4',
  78: 'Feature Request Detail & Quotes',
  79: 'Case #5 · Verified Customer Reply Queue',
  80: 'Case #1 · Mobile Cited Exhibit Sheet',
  81: 'Today · Health Breakdown',
  82: 'How It Works · Notice',
  83: 'How It Works · Investigate',
  84: 'How It Works · Decide',
  85: 'How It Works · Confirm',
  86: 'Sources · CSV Preview & Mapping',
  88: 'Viewer Role · Today Read-Only',
  89: 'Viewer Role · Add Product Blocked',
};

const STATE_NOTES = {
  D06: 'Uses an isolated one-use local recovery token generated in memory; token scrubbed from gallery metadata.',
  D11: 'Read-only guest demo mode on Lumo sample workspace.',
  D38: 'Verified fix case with compact inline customer draft summary; nothing posted automatically.',
  M38: 'Mobile verified fix case with compact customer draft summary; nothing posted automatically.',
  D40: 'Guest demo Ask screen showing cited local sample answer (ev_001–ev_003); no external LLM call.',
  M40: 'Mobile guest demo Ask screen showing cited local sample answer; no external LLM call.',
  D47: 'Local team fixture with 5 active rules + 1 retired rule and retired-rules toggle.',
  D54: 'External alert/tracker integrations are unconnected in local preview.',
  D55: 'Read-only confidence calibration thresholds (80% / 50%) for reference inspection.',
  D57: 'Local team fixture with 6 members (admin/reviewer/viewer), pending invite badge, role filter, search, and permissions table.',
  D63: 'Ask drawer renders cited local sample answer (ev_001–ev_003) without external LLM calls.',
  D65: 'Engineering handoff modal with unconnected GitHub tracker (Create GitHub issue disabled).',
  D69: 'Export capacity plan modal previewing 3 local items; external tracker export unconnected.',
  D70: 'Local read-only shared brief; share token scrubbed from route metadata.',
  D71: 'Real HTTP 404 response from local backend /api/share/expired-demo-token (410/429/503/network checked in regression.mjs).',
  D72: 'Fixture simulation: scoped route interception renders in-progress source reading with actual local sample counts; no external collection starts.',
  D73: 'Fixture simulation: scoped route interception renders first-results ready state with actual local sample counts; no external collection starts.',
  D79: 'Verified reply queue (4 drafts): English-only tone selector (Warm default, Concise, Formal), safe CSV export, reversible manual local posted checklist that resets on leave, 350-char cap, draft-only (no posting).',
  M80: 'Mobile cited exhibit bottom sheet shows matching negative reviews (22) and cited crash issue evidence, not live device telemetry.',
  D86: 'Local 3-row synthetic CSV preview and column mapping; no import persisted.',
  D88: 'Signed-in viewer role confirms write actions (e.g. New investigation) are hidden.',
  D89: 'Signed-in viewer role blocked from onboarding/add-product with explicit admin-only notice.',
};

export function featureFor(id) {
  if ((id >= 1 && id <= 10) || id === 70 || id === 71 || (id >= 82 && id <= 85) || id === 88 || id === 89) {
    return 'Public & Access';
  }
  if (id === 11 || id === 12 || id === 13 || id === 81) return 'Today & Portfolio';
  if ((id >= 14 && id <= 19) || id === 44 || id === 72 || id === 73 || id === 86) return 'Onboarding & Sources';
  if ((id >= 20 && id <= 29) || id === 78) return 'Problems';
  if ((id >= 30 && id <= 38) || id === 79 || id === 80) return 'Case Detail';
  if ((id >= 40 && id <= 43) || (id >= 45 && id <= 49)) return 'Plan & Learned';
  if (id >= 50 && id <= 57) return 'Settings';
  if (id >= 60 && id <= 69) return 'Overlays & Menus';
  if (id >= 74 && id <= 77) return 'Guided Tour';
  return 'Other';
}

export function describeReference(ref) {
  return {
    key: ref.key,
    id: ref.id,
    device: ref.mobile ? 'mobile' : 'desktop',
    file: ref.file,
    title: TITLES[ref.id] || ref.file.replace(/^(screens|mobile)\/\d+-|\.png$/g, '').replace(/-/g, ' '),
    feature: featureFor(ref.id),
    note: STATE_NOTES[ref.key] || '',
    visuallyReviewed: VISUALLY_REVIEWED.has(ref.key),
  };
}
