import { raw } from './api';

export async function downloadAuthenticated(
  path: string,
  headers: Record<string, string>,
  fallbackName: string,
) {
  const res = await raw(path, { headers });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const advertised = res.headers.get('content-disposition')
    ?.split('filename=')[1]?.replace(/"/g, '');
  const filename = (advertised || fallbackName)
    .replace(/[\\/\r\n\0]/g, '_')
    .trim()
    .slice(0, 255) || 'download';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
