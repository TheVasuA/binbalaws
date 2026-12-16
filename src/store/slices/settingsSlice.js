import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

export const DEFAULT_SETTINGS = {
  startingBalance: 0,
  goalTarget: 25000,
  compoundPercent: 2,
  defaultLeverage: 15,
  inrRate: 100,
  maxLeverageWarn: 20,
  riskPerTradePercent: 2,
  maxOpenPositions: 3,
  orderAlertMinutes: 15,
  orderAlertBeep: 1,
  maxOpenOrders: 5,
  dailyLossLimitPercent: 10,
  alarmLossPercent: 8,
  autoCloseOnBreaker: 0,
  allowOrdersAfterBreach: 0,
  baseBalance: 0,
  baseBalanceAlarmPercent: 10,
  baseBalanceAutoClose: 1,
  baseBalanceProfitPercent: 10,
  continuousAlarmEnabled: 1,
  continuousAlarmMinutes: 15,
  alarmTone: 'classic',
  alarmMuted: 0,
};

function getSettingsToken() {
  try {
    const t = sessionStorage.getItem('settingsToken');
    if (t) return t;
    const raw = localStorage.getItem('site_auth_session');
    return raw ? JSON.parse(raw)?.token || '' : '';
  } catch {
    return '';
  }
}

export const fetchSettings = createAsyncThunk(
  'settings/fetch',
  async (_, { getState }) => {
    const res = await fetch('/api/settings');
    const data = await res.json();
    return { ...DEFAULT_SETTINGS, ...(data || {}) };
  },
  {
    condition: (force = false, { getState }) => {
      if (force) return true;
      const { settings } = getState();
      if (settings.loading || settings.loaded) return false;
      return true;
    },
  },
);

export const saveSettingsThunk = createAsyncThunk(
  'settings/save',
  async (partial, { getState, rejectWithValue }) => {
    const token = getSettingsToken();
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'x-settings-token': token } : {}),
      },
      body: JSON.stringify(partial),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return rejectWithValue(json?.error || `HTTP ${res.status}`);
    const merged = { ...getState().settings.data, ...partial };
    return merged;
  },
);

const settingsSlice = createSlice({
  name: 'settings',
  initialState: {
    data: DEFAULT_SETTINGS,
    loaded: false,
    loading: false,
    saving: false,
    error: null,
  },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchSettings.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchSettings.fulfilled, (state, action) => {
        state.data = action.payload;
        state.loaded = true;
        state.loading = false;
        state.error = null;
      })
      .addCase(fetchSettings.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error?.message || 'Failed to load settings';
      })
      .addCase(saveSettingsThunk.pending, (state) => {
        state.saving = true;
      })
      .addCase(saveSettingsThunk.fulfilled, (state, action) => {
        state.data = action.payload;
        state.saving = false;
        state.error = null;
      })
      .addCase(saveSettingsThunk.rejected, (state, action) => {
        state.saving = false;
        state.error = action.payload || action.error?.message || 'Failed to save settings';
      });
  },
});

export default settingsSlice.reducer;
