import { configureStore } from '@reduxjs/toolkit';
import settingsReducer from './slices/settingsSlice';
import tradesReducer from './slices/tradesSlice';
import compoundReducer from './slices/compoundSlice';
import futuresReducer from './slices/futuresSlice';

export const store = configureStore({
  reducer: {
    settings: settingsReducer,
    trades: tradesReducer,
    compound: compoundReducer,
    futures: futuresReducer,
  },
  devTools: process.env.NODE_ENV !== 'production',
});
