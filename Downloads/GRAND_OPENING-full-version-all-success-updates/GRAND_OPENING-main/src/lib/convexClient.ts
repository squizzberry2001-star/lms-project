import { ConvexReactClient } from 'convex/react';
import { anyApi } from 'convex/server';
import { CrewMember, ReportData, TimerRecord } from './types';
import { normalizeStoreName, uid } from './normalize';
import { makeCrew, syncCrewDependentRows } from './reportDefaults';

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
export const convex = convexUrl ? new ConvexReactClient(convexUrl) : null;

// Convex client singleton used by the dashboard and public pages.
export const remoteDb = convex;
const api = anyApi as any;

function nowIso() {
  return new Date().toISOString();
}

function sameCrew(a: CrewMember, b: CrewMember) {
  const nikA = (a.nik || '').trim();
  const nikB = (b.nik || '').trim();
  if (nikA && nikB) return nikA === nikB;
  return a.id === b.id;
}

function mergeRemoteAudienceData(localReport: ReportData, remoteReport: ReportData | null): ReportData {
  if (!remoteReport) return localReport;
  const local = syncCrewDependentRows(localReport);
  const remote = syncCrewDependentRows(remoteReport);

  const crews = [...local.crews];
  remote.crews
    .filter((crew) => crew.createdSource === 'audience')
    .forEach((remoteCrew) => {
      const index = crews.findIndex((crew) => sameCrew(crew, remoteCrew));
      if (index >= 0) {
        crews[index] = {
          ...remoteCrew,
          ...crews[index],
          createdSource: crews[index].createdSource ?? remoteCrew.createdSource,
          groomingPhotoUrl: crews[index].groomingPhotoUrl || remoteCrew.groomingPhotoUrl,
          photoUrl: crews[index].photoUrl || remoteCrew.photoUrl
        };
      } else {
        crews.push(remoteCrew);
      }
    });

  const remoteTimers = remote.timers ?? [];
  const timerIds = new Set((local.timers ?? []).map((timer) => timer.id));
  const timers = [
    ...(local.timers ?? []),
    ...remoteTimers.filter((timer) => !timerIds.has(timer.id))
  ].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const speedGroups = local.speedGroups.map((group) => {
    const remoteGroup = remote.speedGroups.find((item) => item.id === group.id);
    if (!remoteGroup) return group;
    return {
      ...group,
      transactions: group.transactions.map((trx) => {
        const remoteTrx = remoteGroup.transactions.find((item) => item.id === trx.id);
        if (!remoteTrx) return trx;
        return {
          ...trx,
          actualTime: trx.actualTime || remoteTrx.actualTime || '',
          keterangan: trx.keterangan && trx.keterangan !== '-' ? trx.keterangan : (remoteTrx.keterangan || trx.keterangan),
          gapFinding: trx.gapFinding && trx.gapFinding !== '-' ? trx.gapFinding : (remoteTrx.gapFinding || trx.gapFinding),
          correction: trx.correction && trx.correction !== '-' ? trx.correction : (remoteTrx.correction || trx.correction),
          capturedAt: trx.capturedAt || remoteTrx.capturedAt,
          capturedByDeviceId: trx.capturedByDeviceId || remoteTrx.capturedByDeviceId,
          lockedByDeviceId: trx.lockedByDeviceId || remoteTrx.lockedByDeviceId,
          lockedAt: trx.lockedAt || remoteTrx.lockedAt,
          noteUpdatedAt: trx.noteUpdatedAt || remoteTrx.noteUpdatedAt
        };
      })
    };
  });

  return syncCrewDependentRows({
    ...local,
    crews,
    timers,
    speedGroups,
    timerSessionActive: local.timerSessionActive ?? remote.timerSessionActive,
    updatedAt: nowIso()
  });
}

async function getRemoteReportById(id: string): Promise<ReportData | null> {
  if (!convex) return null;
  const report = await convex.query(api.stores.getById, { storeId: id }) as ReportData | null;
  return report ? syncCrewDependentRows(report) : null;
}

async function getRemoteReportByToken(token: string): Promise<{ id: string; report: ReportData } | null> {
  if (!convex) return null;
  const row = await convex.query(api.stores.getByToken, { token }) as { id: string; reportData: ReportData } | null;
  if (!row?.reportData) return null;
  return { id: row.id, report: syncCrewDependentRows(row.reportData) };
}

async function updateRemoteReport(id: string, report: ReportData) {
  if (!convex) return;
  const synced = syncCrewDependentRows({ ...report, id, updatedAt: nowIso() });
  await convex.mutation(api.stores.upsert, { reportData: synced });
}

export async function listRemoteReports() {
  if (!convex) return [];
  return await convex.query(api.stores.list, {}) as {
    id: string;
    storeName: string;
    storeKey: string;
    audienceToken: string;
    updatedAt: string;
  }[];
}

export async function loadRemoteReport(id: string): Promise<ReportData | null> {
  return await getRemoteReportById(id);
}

export async function upsertRemoteReport(report: ReportData) {
  if (!convex) return;
  const now = nowIso();
  let remote: ReportData | null = null;
  try { remote = await getRemoteReportById(report.id); } catch { remote = null; }
  const payload = mergeRemoteAudienceData(syncCrewDependentRows({ ...report, updatedAt: now }), remote);
  await convex.mutation(api.stores.upsert, { reportData: payload });
}

export async function uploadMedia(file: File, _storeId: string): Promise<string> {
  if (!convex) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  const uploadUrl = await convex.mutation(api.stores.generateUploadUrl, {}) as string;
  const result = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file
  });
  if (!result.ok) throw new Error('Upload media ke Convex gagal.');
  const { storageId } = await result.json() as { storageId: string };
  const url = await convex.query(api.stores.getStorageUrl, { storageId }) as string | null;
  if (!url) throw new Error('URL media Convex tidak ditemukan.');
  return url;
}

export async function getPublicStoreByToken(token: string): Promise<ReportData | null> {
  const row = await getRemoteReportByToken(token);
  return row?.report ?? null;
}

export async function submitAudienceProfile(token: string, payload: Record<string, unknown>) {
  if (!convex) return;
  try {
    await convex.mutation(api.stores.submitAudienceProfile, { token, payload });
  } catch (directError) {
    const row = await getRemoteReportByToken(token);
    if (!row) throw directError instanceof Error ? directError : new Error('Store tidak ditemukan.');
    const report = syncCrewDependentRows(row.report);
    const nik = String(payload.nik ?? '').trim();
    const name = String(payload.name ?? '').trim().toUpperCase();
    const groomingPhotoUrl = String(payload.groomingPhotoUrl ?? '');
    const existingIndex = report.crews.findIndex((crew) => (nik && crew.nik === nik) || crew.name === name);
    const nextCrew = existingIndex >= 0
      ? {
          ...report.crews[existingIndex],
          name,
          nik,
          level: String(payload.level ?? report.crews[existingIndex].level) as any,
          photoUrl: report.crews[existingIndex].photoUrl || groomingPhotoUrl,
          groomingPhotoUrl: groomingPhotoUrl || report.crews[existingIndex].groomingPhotoUrl,
          createdSource: 'audience' as const
        }
      : makeCrew({
          id: `crew_${nik || uid('aud')}`,
          name,
          nik,
          level: String(payload.level ?? 'MG1') as any,
          photoUrl: groomingPhotoUrl,
          groomingPhotoUrl,
          createdSource: 'audience'
        });
    const crews = existingIndex >= 0
      ? report.crews.map((crew, index) => index === existingIndex ? nextCrew : crew)
      : [...report.crews, nextCrew];
    await updateRemoteReport(row.id, syncCrewDependentRows({ ...report, crews, updatedAt: nowIso() }));
  }
}

export async function claimAudienceTransaction(token: string, payload: { groupId: string; transactionId: string; deviceId: string }) {
  if (!convex) return;
  await convex.mutation(api.stores.claimAudienceTransaction, { token, payload });
}

export async function submitAudienceTransactionNote(token: string, payload: { groupId: string; transactionId: string; deviceId: string; keterangan: string }) {
  if (!convex) return;
  await convex.mutation(api.stores.submitAudienceTransactionNote, { token, payload });
}

export async function submitAudienceTimer(token: string, payload: TimerRecord) {
  if (!convex) return;
  await convex.mutation(api.stores.submitAudienceTimer, { token, payload });
}

function watchQuery(args: { ref: any; params: Record<string, unknown>; callback: () => void }) {
  if (!convex) return () => undefined;
  try {
    const watch = (convex as any).watchQuery?.(args.ref, args.params);
    if (watch?.onUpdate) return watch.onUpdate(args.callback);
  } catch {
    // Polling fallback below.
  }
  let closed = false;
  let last = '';
  async function poll() {
    if (closed || !convex) return;
    try {
      const result = await convex.query(args.ref, args.params);
      const snapshot = JSON.stringify(result ?? null);
      if (last && snapshot !== last) args.callback();
      last = snapshot;
    } catch {
      // Keep polling silently so temporary offline errors don't break the page.
    }
  }
  const timer = window.setInterval(poll, 1600);
  void poll();
  return () => {
    closed = true;
    window.clearInterval(timer);
  };
}

export function subscribeReports(callback: () => void) {
  return watchQuery({ ref: api.stores.list, params: {}, callback });
}

export function subscribeReport(id: string, callback: () => void) {
  return watchQuery({ ref: api.stores.getById, params: { storeId: id }, callback });
}

export function subscribeReportByToken(token: string, callback: () => void) {
  return watchQuery({ ref: api.stores.getByToken, params: { token }, callback });
}

export async function deleteStoreMedia(_storeId: string) {
  // Convex storage files are managed by Convex. Existing media URLs remain attached in reportData.
}

export async function deleteRemoteReport(id: string) {
  if (!convex) return;
  await deleteStoreMedia(id);
  await convex.mutation(api.stores.deleteById, { storeId: id });
}
