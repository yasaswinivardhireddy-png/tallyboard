import { createApi } from '@tallyboard/core';
import { Platform } from 'react-native';

/** Inside an emulator, "localhost" is the emulator itself. Android offers the developer's machine at 10.0.2.2. */
const LOCAL = Platform.select({ android: 'http://10.0.2.2:8787', default: 'http://localhost:8787' });
const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? LOCAL;

/** The operating system keeps the session cookie, where no script can read it. */
export const api = createApi((path, init) => fetch(baseUrl + path, { ...init, credentials: 'include' }));
