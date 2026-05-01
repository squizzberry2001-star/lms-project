import { mutationGeneric, queryGeneric } from "convex/server";
import { v } from "convex/values";

function nowIso() {
  return new Date().toISOString();
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

function upper(value: unknown) {
  return text(value).toUpperCase();
}

function safeId(value: unknown) {
  return text(value).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "item";
}

async function findByStoreId(ctx: any, storeId: string) {
  return await ctx.db
    .query("stores")
    .withIndex("by_store_id", (q: any) => q.eq("storeId", storeId))
    .unique();
}

async function findByToken(ctx: any, token: string) {
  return await ctx.db
    .query("stores")
    .withIndex("by_audience_token", (q: any) => q.eq("audienceToken", token))
    .unique();
}

function storePayload(reportData: any) {
  return {
    storeId: text(reportData?.id),
    storeName: text(reportData?.storeName),
    storeKey: text(reportData?.storeKey || reportData?.general?.storeCode || reportData?.storeName),
    audienceToken: text(reportData?.audienceToken),
    reportData,
    updatedAt: text(reportData?.updatedAt) || nowIso(),
  };
}

async function saveReport(ctx: any, reportData: any) {
  const payload = storePayload({ ...reportData, updatedAt: nowIso() });
  if (!payload.storeId) throw new Error("Report id kosong.");
  if (!payload.audienceToken) throw new Error("Audience token kosong.");
  const existing = await findByStoreId(ctx, payload.storeId);
  if (existing) {
    await ctx.db.patch(existing._id, payload);
  } else {
    await ctx.db.insert("stores", payload);
  }
  return payload.reportData;
}

function getGroups(reportData: any) {
  return Array.isArray(reportData?.speedGroups) ? reportData.speedGroups : [];
}

function updateGroupTransaction(reportData: any, groupId: string, transactionId: string, updater: (trx: any, group: any) => any) {
  const speedGroups = getGroups(reportData).map((group: any) => {
    if (group?.id !== groupId) return group;
    return {
      ...group,
      transactions: (Array.isArray(group.transactions) ? group.transactions : []).map((trx: any) => {
        if (trx?.id !== transactionId) return trx;
        return updater(trx, group);
      }),
    };
  });
  return { ...reportData, speedGroups, updatedAt: nowIso() };
}

function groupById(reportData: any, groupId: string) {
  return getGroups(reportData).find((group: any) => group?.id === groupId);
}

function transactionById(group: any, transactionId: string) {
  return (Array.isArray(group?.transactions) ? group.transactions : []).find((trx: any) => trx?.id === transactionId);
}

export const list = queryGeneric({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const rows = await ctx.db.query("stores").collect();
    return rows
      .map((row: any) => ({
        id: row.storeId,
        storeName: row.storeName,
        storeKey: row.storeKey,
        audienceToken: row.audienceToken,
        updatedAt: row.updatedAt,
      }))
      .sort((a: any, b: any) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  },
});

export const getById = queryGeneric({
  args: { storeId: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const row = await findByStoreId(ctx, args.storeId);
    return row?.reportData ?? null;
  },
});

export const getByToken = queryGeneric({
  args: { token: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const row = await findByToken(ctx, args.token);
    return row ? { id: row.storeId, reportData: row.reportData } : null;
  },
});

export const upsert = mutationGeneric({
  args: { reportData: v.any() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await saveReport(ctx, args.reportData);
    return null;
  },
});

export const deleteById = mutationGeneric({
  args: { storeId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await findByStoreId(ctx, args.storeId);
    if (row) await ctx.db.delete(row._id);
    return null;
  },
});

export const generateUploadUrl = mutationGeneric({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const getStorageUrl = queryGeneric({
  args: { storageId: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    return await ctx.storage.getUrl(args.storageId as any);
  },
});

export const submitAudienceProfile = mutationGeneric({
  args: { token: v.string(), payload: v.any() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await findByToken(ctx, args.token);
    if (!row) throw new Error("Link audience tidak valid.");
    const reportData = row.reportData ?? {};
    const payload = args.payload ?? {};
    const nik = text(payload.nik);
    const name = upper(payload.name);
    const groomingPhotoUrl = text(payload.groomingPhotoUrl);
    const level = text(payload.level) || "MG1";
    const crewId = `crew_${safeId(nik || name)}`;
    const nextCrew = {
      id: crewId,
      name,
      nik,
      level,
      photoUrl: groomingPhotoUrl,
      groomingPhotoUrl,
      createdSource: "audience",
    };
    const crews = Array.isArray(reportData.crews) ? reportData.crews : [];
    const existingIndex = crews.findIndex((crew: any) => (nik && crew?.nik === nik) || (name && upper(crew?.name) === name));
    const nextCrews = existingIndex >= 0
      ? crews.map((crew: any, index: number) => index === existingIndex ? { ...crew, ...nextCrew, photoUrl: crew?.photoUrl || groomingPhotoUrl } : crew)
      : [...crews, nextCrew];
    await saveReport(ctx, { ...reportData, crews: nextCrews, updatedAt: nowIso() });
    return null;
  },
});

export const claimAudienceTransaction = mutationGeneric({
  args: { token: v.string(), payload: v.any() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await findByToken(ctx, args.token);
    if (!row) throw new Error("Link timer tidak valid.");
    const reportData = row.reportData ?? {};
    const groupId = text(args.payload?.groupId);
    const transactionId = text(args.payload?.transactionId);
    const deviceId = text(args.payload?.deviceId);
    if (!groupId || !transactionId || !deviceId) throw new Error("Payload transaksi tidak lengkap.");
    const group = groupById(reportData, groupId);
    if (!group?.timerEnabled) throw new Error("Simulasi belum dimulai oleh fasilitator.");
    const trx = transactionById(group, transactionId);
    if (!trx) throw new Error("Transaksi tidak ditemukan.");
    if (trx.actualTime) throw new Error("Transaksi ini sudah terekam.");
    if (trx.lockedByDeviceId && trx.lockedByDeviceId !== deviceId) throw new Error("Transaksi sudah dipilih customer lain.");
    const nextData = updateGroupTransaction(reportData, groupId, transactionId, (current) => ({
      ...current,
      lockedByDeviceId: deviceId,
      lockedAt: current.lockedAt || nowIso(),
    }));
    await saveReport(ctx, nextData);
    return null;
  },
});

export const submitAudienceTransactionNote = mutationGeneric({
  args: { token: v.string(), payload: v.any() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await findByToken(ctx, args.token);
    if (!row) throw new Error("Link timer tidak valid.");
    const reportData = row.reportData ?? {};
    const groupId = text(args.payload?.groupId);
    const transactionId = text(args.payload?.transactionId);
    const deviceId = text(args.payload?.deviceId);
    const note = text(args.payload?.keterangan) || "-";
    const group = groupById(reportData, groupId);
    if (!group?.timerEnabled) throw new Error("Simulasi belum dimulai oleh fasilitator.");
    const trx = transactionById(group, transactionId);
    if (!trx) throw new Error("Transaksi tidak ditemukan.");
    if (trx.lockedByDeviceId && trx.lockedByDeviceId !== deviceId) throw new Error("Transaksi sedang dipakai customer lain.");
    const nextData = updateGroupTransaction(reportData, groupId, transactionId, (current) => ({
      ...current,
      keterangan: note,
      noteUpdatedAt: nowIso(),
    }));
    await saveReport(ctx, nextData);
    return null;
  },
});

export const submitAudienceTimer = mutationGeneric({
  args: { token: v.string(), payload: v.any() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await findByToken(ctx, args.token);
    if (!row) throw new Error("Link timer tidak valid.");
    const reportData = row.reportData ?? {};
    const payload = args.payload ?? {};
    const groupId = text(payload.groupId);
    const transactionId = text(payload.transactionId);
    const deviceId = text(payload.deviceId);
    const elapsedText = text(payload.elapsedText);
    if (!groupId || !transactionId || !elapsedText) throw new Error("Payload timer tidak lengkap.");
    const group = groupById(reportData, groupId);
    if (!group?.timerEnabled) throw new Error("Kelompok timer belum diaktifkan fasilitator.");
    const trx = transactionById(group, transactionId);
    if (!trx) throw new Error("Transaksi tidak ditemukan.");
    if (trx.actualTime) return null;
    if (trx.lockedByDeviceId && deviceId && trx.lockedByDeviceId !== deviceId) throw new Error("Transaksi sudah dipilih customer lain.");
    let nextData = updateGroupTransaction(reportData, groupId, transactionId, (current) => ({
      ...current,
      actualTime: elapsedText,
      keterangan: text(payload.keterangan) || current.keterangan || "-",
      capturedAt: text(payload.createdAt) || nowIso(),
      capturedByDeviceId: deviceId,
      lockedByDeviceId: current.lockedByDeviceId || deviceId,
      lockedAt: current.lockedAt || text(payload.createdAt) || nowIso(),
    }));
    const timers = Array.isArray(reportData.timers) ? reportData.timers : [];
    nextData = { ...nextData, timers: [payload, ...timers.filter((timer: any) => timer?.id !== payload.id)] };
    await saveReport(ctx, nextData);
    return null;
  },
});
