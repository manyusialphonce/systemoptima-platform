// Session bearer token kept strictly in JS memory alongside server-issued HttpOnly cookie
// (never persisted to localStorage or sessionStorage).
let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface DistributionMetadata {
  appVersion: string;
  pwa: {
    manifestUrl: string;
    installable: boolean;
  };
  android: {
    packageId: string;
    architecture: 'twa';
    assetLinksUrl: string;
    assetLinksConfigured: boolean;
    apkAvailable: boolean;
    apkDownloadUrl: string | null;
    apkSizeBytes: number | null;
    apkSha256: string | null;
    playStoreUrl: string | null;
  };
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(
      'You appear to be offline. Reconnect to the internet to communicate with SYSTEMOPTIMA.',
      0,
    );
  }

  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'SYSTEMOPTIMA');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (options.body && !(options.body instanceof ArrayBuffer) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new ApiError(
      'Network connection interrupted. Check your internet connection and try again.',
      0,
    );
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  if (!response.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) || `Request failed (${response.status})`;
    throw new ApiError(errMsg, response.status);
  }

  return data as T;
}

export async function uploadZipFile<T>(
  workspaceId: string,
  projectId: string,
  file: File,
): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(
      'Cannot upload source archives while offline. Connect to the internet and try again.',
      0,
    );
  }

  const buffer = await file.arrayBuffer();
  const headers = new Headers({
    'Content-Type': 'application/zip',
    'X-File-Name': file.name,
    'X-Requested-With': 'SYSTEMOPTIMA',
  });
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  let response: Response;
  try {
    response = await fetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/upload-zip`,
      {
        method: 'POST',
        credentials: 'include',
        headers,
        body: buffer,
      },
    );
  } catch {
    throw new ApiError(
      'Archive upload interrupted due to a network error. Please verify your connection.',
      0,
    );
  }

  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!response.ok) {
    throw new ApiError(data?.error || `Upload failed (${response.status})`, response.status);
  }
  return data as T;
}
