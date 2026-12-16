export const GOAL_FIELDS = [
  {
    key: 'startingBalance',
    label: 'Starting Balance',
    unit: 'USD',
    step: '10',
    min: 0,
    help: 'Initial balance for the Goal Tracker ladder (0 = use current/saved balance).',
  },
  {
    key: 'goalTarget',
    label: 'Goal Target',
    unit: 'USD',
    step: '100',
    min: 0,
    help: 'The account balance you are compounding toward.',
  },
  {
    key: 'compoundPercent',
    label: 'Compound % per Trade',
    unit: '%',
    step: '0.1',
    min: 0,
    help: 'Target gain per trade used to project the milestone ladder.',
  },
  {
    key: 'inrRate',
    label: 'USD → INR Rate',
    unit: '₹/$',
    step: '0.5',
    min: 0,
    help: 'Multiplier used to show PnL in rupees.',
  },
];

export const POSITION_FIELDS = [
  {
    key: 'riskPerTradePercent',
    label: 'Risk per Trade',
    unit: '% of wallet',
    step: '0.1',
    min: 0,
    help: 'How much of the wallet you are willing to lose on a single stop loss.',
  },
  {
    key: 'defaultLeverage',
    label: 'Default Leverage',
    unit: 'x',
    step: '1',
    min: 1,
    help: 'Leverage pre-filled when opening a new futures order.',
  },
  {
    key: 'maxLeverageWarn',
    label: 'High-Leverage Warning',
    unit: 'x',
    step: '1',
    min: 1,
    help: 'Positions at or above this leverage are flagged as high risk.',
  },
  {
    key: 'maxOpenPositions',
    label: 'Max Open Positions',
    unit: 'positions',
    step: '1',
    min: 1,
    help: 'A danger badge appears in the header when open positions exceed this.',
  },
  {
    key: 'maxOpenOrders',
    label: 'Max Open Orders',
    unit: 'orders',
    step: '1',
    min: 1,
    help: 'Warning when open orders reach this count.',
  },
];

export const LOSS_LIMIT_FIELDS = [
  {
    key: 'dailyLossLimitPercent',
    label: 'Daily Loss Circuit Breaker',
    unit: '% of margin',
    step: '0.5',
    min: 0,
    help: "Once today's realized loss reaches this % of margin balance, new orders are blocked.",
  },
  {
    key: 'alarmLossPercent',
    label: 'Daily Loss Alarm',
    unit: '% of margin',
    step: '0.5',
    min: 0,
    help: 'Beep + alert (early warning) when daily loss reaches this % — set below the circuit breaker.',
  },
];

export const BASE_BALANCE_FIELDS = [
  {
    key: 'baseBalance',
    label: 'Base Balance Protection',
    unit: 'USD',
    step: '100',
    min: 0,
    help: 'Close all positions without asking once overall balance reaches this.',
  },
  {
    key: 'baseBalanceAlarmPercent',
    label: 'Base Balance Alarm %',
    unit: '% above',
    step: '1',
    min: 0,
    help: 'Alarm fires when balance drops to this % above base (e.g. 600 + 10% → 660).',
  },
  {
    key: 'baseBalanceProfitPercent',
    label: 'Daily Profit % added to Base',
    unit: '%',
    step: '1',
    min: 0,
    help: 'Today profit % added to base balance next day.',
  },
];

export const ORDER_ALERT_FIELDS = [
  {
    key: 'orderAlertMinutes',
    label: 'Order Alert Duration',
    unit: 'minutes',
    step: '1',
    min: 1,
    help: 'New-order alarm stays active this long (dismiss manually or auto-clears).',
  },
];

export const EDITABLE_SECTIONS = new Set(['risk', 'trading', 'alarm']);

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', desc: 'Account & live snapshot', icon: 'activity' },
  { id: 'risk', label: 'Risk & Protection', desc: 'Breaker & base floor', icon: 'shield' },
  { id: 'trading', label: 'Trading & Goals', desc: 'Sizing, limits & targets', icon: 'sliders' },
  { id: 'alarm', label: 'Alerts & Alarm', desc: 'Tones & notifications', icon: 'bell' },
  { id: 'appearance', label: 'Appearance', desc: 'Themes & wallpapers', icon: 'palette' },
  { id: 'security', label: 'Security', desc: 'Password & session lock', icon: 'lock' },
];
