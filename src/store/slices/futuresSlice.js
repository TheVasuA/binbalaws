import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

export const fetchFuturesSnapshot = createAsyncThunk(
  'futures/fetchSnapshot',
  async () => {
    const res = await fetch('/api/futures?type=positions');
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    return json.data || {};
  },
  {
    condition: (force = false, { getState }) => {
      if (force) return true;
      const { futures } = getState();
      if (futures.loading) return false;
      if (futures.loaded && Date.now() - futures.lastFetched < 5000) return false;
      return true;
    },
  },
);

const futuresSlice = createSlice({
  name: 'futures',
  initialState: {
    account: null,
    positions: [],
    openOrders: [],
    loaded: false,
    loading: false,
    lastFetched: 0,
  },
  reducers: {
    setFuturesLive(state, action) {
      if (action.payload.account !== undefined) state.account = action.payload.account;
      if (action.payload.positions !== undefined) state.positions = action.payload.positions;
      if (action.payload.openOrders !== undefined) state.openOrders = action.payload.openOrders;
      state.loaded = true;
      state.lastFetched = Date.now();
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchFuturesSnapshot.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchFuturesSnapshot.fulfilled, (state, action) => {
        state.account = action.payload.account || null;
        state.positions = action.payload.positions || [];
        state.openOrders = action.payload.openOrders || [];
        state.loaded = true;
        state.loading = false;
        state.lastFetched = Date.now();
      })
      .addCase(fetchFuturesSnapshot.rejected, (state) => {
        state.loading = false;
      });
  },
});

export const { setFuturesLive } = futuresSlice.actions;
export default futuresSlice.reducer;
