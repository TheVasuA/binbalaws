import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

const CACHE_TTL_MS = 30_000;

export const fetchTrades = createAsyncThunk(
  'trades/fetch',
  async (limit = 1000) => {
    const res = await fetch(`/api/trades?type=pnl&limit=${limit}`);
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    return json.data || [];
  },
  {
    condition: (arg, { getState }) => {
      if (arg && typeof arg === 'object' && arg.force) return true;
      const { trades } = getState();
      if (trades.loading) return false;
      if (trades.loaded && Date.now() - trades.lastFetched < CACHE_TTL_MS) {
        return false;
      }
      return true;
    },
  },
);

const tradesSlice = createSlice({
  name: 'trades',
  initialState: {
    items: [],
    loaded: false,
    loading: false,
    error: null,
    lastFetched: 0,
  },
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchTrades.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchTrades.fulfilled, (state, action) => {
        state.items = action.payload;
        state.loaded = true;
        state.loading = false;
        state.error = null;
        state.lastFetched = Date.now();
      })
      .addCase(fetchTrades.rejected, (state, action) => {
        state.loading = false;
        state.error = action.error?.message || 'Failed to load trades';
      });
  },
});

export default tradesSlice.reducer;
