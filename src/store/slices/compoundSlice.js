import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';

export const fetchCompound = createAsyncThunk(
  'compound/fetch',
  async () => {
    const res = await fetch('/api/compound');
    const data = await res.json();
    return {
      startingBalance: data?.startingBalance > 0 ? Number(data.startingBalance) : null,
      completedTrades: Array.isArray(data?.completedTrades) ? data.completedTrades : [],
    };
  },
  {
    condition: (force = false, { getState }) => {
      if (force) return true;
      const { compound } = getState();
      return !compound.loading && !compound.loaded;
    },
  },
);

export const saveCompoundThunk = createAsyncThunk(
  'compound/save',
  async ({ startingBalance, completedTrades }) => {
    await fetch('/api/compound', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startingBalance, completedTrades }),
    });
    return { startingBalance, completedTrades };
  },
);

const compoundSlice = createSlice({
  name: 'compound',
  initialState: {
    startingBalance: null,
    completedTrades: [],
    loaded: false,
    loading: false,
  },
  reducers: {
    setCompoundLocal(state, action) {
      if (action.payload.startingBalance !== undefined) {
        state.startingBalance = action.payload.startingBalance;
      }
      if (action.payload.completedTrades !== undefined) {
        state.completedTrades = action.payload.completedTrades;
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCompound.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchCompound.fulfilled, (state, action) => {
        state.startingBalance = action.payload.startingBalance;
        state.completedTrades = action.payload.completedTrades;
        state.loaded = true;
        state.loading = false;
      })
      .addCase(fetchCompound.rejected, (state) => {
        state.loading = false;
        state.loaded = true;
      })
      .addCase(saveCompoundThunk.fulfilled, (state, action) => {
        state.startingBalance = action.payload.startingBalance;
        state.completedTrades = action.payload.completedTrades;
      });
  },
});

export const { setCompoundLocal } = compoundSlice.actions;
export default compoundSlice.reducer;
