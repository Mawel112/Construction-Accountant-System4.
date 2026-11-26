import axios from 'axios';

export const TOKEN_STORAGE_KEY = 'amiisaan_auth_token';

const configuredApiBase = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
const apiBaseUrl = configuredApiBase ? `${configuredApiBase.replace(/\/+$/, '')}/api` : '/api';

export const api = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (token && token !== 'undefined' && token !== 'null') {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => {
    const contentType = String(response.headers?.['content-type'] || '').toLowerCase();
    if (
      typeof response.data === 'string' &&
      (contentType.includes('text/html') || response.data.trimStart().startsWith('<'))
    ) {
      return Promise.reject(
        new Error(
          'Backend API returned HTML instead of JSON. Ensure the API server is running or Vercel /api routes are configured.'
        )
      );
    }
    return response;
  },
  (error) => {
    if (error?.response?.status === 401) {
      const currentPath = window.location.pathname;
      if (currentPath !== '/login') {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    }
    return Promise.reject(error);
  }
);

export function extractApiError(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (axios.isAxiosError(err)) {
    const msg = (err.response?.data as { error?: string } | undefined)?.error;
    if (msg) return msg;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
