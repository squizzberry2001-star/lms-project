import { ReportData, StoreHistoryItem } from './types';

const HISTORY_KEY = 'regional-bestie-nso-history';
const REPORT_PREFIX = 'regional-bestie-nso-report:';

export function getHistory(): StoreHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as StoreHistoryItem[];
  } catch {
    return [];
  }
}

export function saveHistory(items: StoreHistoryItem[]) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
}

export function upsertHistory(report: ReportData) {
  const items = getHistory().filter((item) => item.id !== report.id);
  items.unshift({
    id: report.id,
    storeName: report.storeName,
    storeKey: report.storeKey,
    audienceToken: report.audienceToken,
    updatedAt: report.updatedAt
  });
  saveHistory(items);
}

export function getReport(id: string): ReportData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${REPORT_PREFIX}${id}`);
    return raw ? (JSON.parse(raw) as ReportData) : null;
  } catch {
    return null;
  }
}

export function saveReport(report: ReportData) {
  if (typeof window === 'undefined') return;
  const next = { ...report, updatedAt: new Date().toISOString() };
  localStorage.setItem(`${REPORT_PREFIX}${report.id}`, JSON.stringify(next));
  upsertHistory(next);
}

export function deleteReport(id: string) {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(`${REPORT_PREFIX}${id}`);
  saveHistory(getHistory().filter((item) => item.id !== id));
}

export function findReportByToken(token: string): ReportData | null {
  const item = getHistory().find((history) => history.audienceToken === token);
  return item ? getReport(item.id) : null;
}

export function clearAllLocalData() {
  if (typeof window === 'undefined') return;
  getHistory().forEach((item) => localStorage.removeItem(`${REPORT_PREFIX}${item.id}`));
  localStorage.removeItem(HISTORY_KEY);
}
