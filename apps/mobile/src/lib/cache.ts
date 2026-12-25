import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { createQueryClient } from '@tallyboard/core/react';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { focusManager, onlineManager } from '@tanstack/react-query';
import type { PersistQueryClientOptions } from '@tanstack/react-query-persist-client';
import { AppState, type AppStateStatus } from 'react-native';

const DAY = 24 * 60 * 60 * 1000;

/** What a person has seen today can be opened again without a connection, for example on the shop floor. */
export const queryClient = createQueryClient({ gcTime: DAY, networkMode: 'offlineFirst' });

const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'tallyboard-cache', throttleTime: 2000 });

/** Writing waits two seconds. Without this, an app that is closed in that time would open with the last person's data. */
export const forgetStoredData = (): void => void persister.removeClient();

export const persistOptions: Omit<PersistQueryClientOptions, 'queryClient'> = {
  persister,
  maxAge: DAY,
  buster: 'v1',
  dehydrateOptions: {
    // The session holds a security token, so it never goes to storage.
    shouldDehydrateQuery: (query) => query.state.status === 'success' && query.queryKey[0] !== 'session',
  },
};

/** Tells the query library about the connection and about the app coming back to the front. A browser does this by itself. */
export function watchDevice(): () => void {
  onlineManager.setEventListener((setOnline) => NetInfo.addEventListener(({ isConnected }) => setOnline(isConnected !== false)));
  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => focusManager.setFocused(status === 'active'));
  return () => subscription.remove();
}
