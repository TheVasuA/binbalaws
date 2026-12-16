'use client';

import { useEffect } from 'react';
import { Provider, useDispatch } from 'react-redux';
import { store } from '@/store';
import { fetchSettings } from '@/store/slices/settingsSlice';
import { fetchCompound } from '@/store/slices/compoundSlice';
import { fetchFuturesSnapshot } from '@/store/slices/futuresSlice';
import { fetchTrades } from '@/store/slices/tradesSlice';

function StoreHydrator({ children }) {
  const dispatch = useDispatch();

  useEffect(() => {
    // Hydrate core slices once at app startup so route transitions are instant.
    dispatch(fetchSettings());
    dispatch(fetchCompound());
    dispatch(fetchFuturesSnapshot());
    dispatch(fetchTrades(1000));
  }, [dispatch]);

  return children;
}

export default function StoreProvider({ children }) {
  return (
    <Provider store={store}>
      <StoreHydrator>{children}</StoreHydrator>
    </Provider>
  );
}
