import type { ProjectDocumentCategory } from '../types/index.ts';

export const DOCUMENT_CATEGORIES: ProjectDocumentCategory[] = [
  'Notary Agreement',
  'Contract',
  'Photo',
  'Permit / License',
  'BOQ / Drawing',
  'Invoice / Receipt',
  'Other',
];

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024; // 8 MB

export const ACCEPT_DOCUMENT_TYPES =
  '.pdf,.jpg,.jpeg,.png,.webp,.gif,.doc,.docx,.xls,.xlsx,.txt,image/jpeg,image/png,image/webp,image/gif,application/pdf';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.txt',
]);

export function validateDocumentFile(file: File): string | null {
  if (file.size === 0) {
    return `"${file.name}" is empty.`;
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return `"${file.name}" exceeds the 8 MB limit.`;
  }
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `"${file.name}" format is not supported. Allowed: PDF, JPG, PNG, WEBP, GIF, Word, Excel, TXT.`;
  }
  return null;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file contents.'));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isImageMime(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

export function isPdfMime(mimeType: string): boolean {
  return mimeType === 'application/pdf';
}

export function defaultDocTitleFromFile(fileName: string): string {
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  return base.replace(/[_-]+/g, ' ').trim() || fileName;
}

export function inferCategoryFromFile(file: File): ProjectDocumentCategory {
  if (file.type.startsWith('image/')) return 'Photo';
  const lower = file.name.toLowerCase();
  if (lower.includes('notar')) return 'Notary Agreement';
  if (lower.includes('contract') || lower.includes('heshiis')) return 'Contract';
  if (lower.includes('permit') || lower.includes('license') || lower.includes('ruqsad')) return 'Permit / License';
  if (lower.includes('boq') || lower.includes('drawing') || lower.includes('plan')) return 'BOQ / Drawing';
  if (lower.includes('invoice') || lower.includes('receipt') || lower.includes('rasiid')) return 'Invoice / Receipt';
  return 'Notary Agreement';
}

export function categoryBadgeClass(category: ProjectDocumentCategory): string {
  switch (category) {
    case 'Notary Agreement':
      return 'bg-blue-50 text-[#0B4A99] border border-blue-200/70';
    case 'Contract':
      return 'bg-indigo-50 text-indigo-700 border border-indigo-200/70';
    case 'Photo':
      return 'bg-cyan-50 text-cyan-700 border border-cyan-200/70';
    case 'Permit / License':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200/70';
    case 'BOQ / Drawing':
      return 'bg-violet-50 text-violet-700 border border-violet-200/70';
    case 'Invoice / Receipt':
      return 'bg-amber-50 text-amber-700 border border-amber-200/70';
    default:
      return 'bg-slate-100 text-slate-600 border border-slate-200/70';
  }
}
