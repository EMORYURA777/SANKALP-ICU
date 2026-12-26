import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  BedLiveOverride,
  FacilityRecord,
  InputFormat,
  PatientRecord,
  TransferStatus,
} from '../engine/types';

export interface SavedShiftSummary {
  id: string;
  shiftLabel: string;
  status: 'active' | 'archived';
  sourceFormats: InputFormat[];
  facilityCount: number;
  patientCount: number;
  criticalCount: number;
  highCount: number;
  redactionCount: number;
  updatedAtIso: string | null;
}

export interface SavedShiftDocument extends SavedShiftSummary {
  ownerId: string;
  facilities: FacilityRecord[];
  patients: PatientRecord[];
  transferStatuses: Record<string, TransferStatus>;
}

export interface BedAuditDoc {
  ownerId: string;
  shiftId: string;
  facilityId: string;
  bedToken: string;
  spo2Scale2: boolean;
  pharmacistReviewed: boolean;
  pharmacistNote: string;
  checkedActionIds: string[];
  liveOverride?: BedLiveOverride | null;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 100) || `shift-${Date.now()}`;
}

export function makeBedAuditId(facilityId: string, bedToken: string): string {
  return sanitizeId(`${facilityId}__${bedToken}`);
}

function tsToIso(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return null;
}

/**
 * Recursively strips undefined keys so Firestore never rejects payloads with undefined values.
 */
function stripUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

export async function ensureUserProfile(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || 'ICU Clinician').slice(0, 80),
        role: 'clinician',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listUserShifts(): Promise<SavedShiftSummary[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const path = 'shifts';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        shiftLabel: String(data.shiftLabel ?? 'Untitled Shift'),
        status: data.status === 'archived' ? 'archived' : 'active',
        sourceFormats: Array.isArray(data.sourceFormats) ? (data.sourceFormats as InputFormat[]) : ['JSON'],
        facilityCount: Number(data.facilityCount ?? 0),
        patientCount: Number(data.patientCount ?? 0),
        criticalCount: Number(data.criticalCount ?? 0),
        highCount: Number(data.highCount ?? 0),
        redactionCount: Number(data.redactionCount ?? 0),
        updatedAtIso: tsToIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveShiftSnapshot(params: {
  shiftId?: string;
  shiftLabel: string;
  sourceFormats: InputFormat[];
  facilities: FacilityRecord[];
  patients: PatientRecord[];
  transferStatuses?: Record<string, TransferStatus>;
  criticalCount: number;
  highCount: number;
  redactionCount: number;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google to save shifts to the cloud.');
  const shiftId = params.shiftId ? sanitizeId(params.shiftId) : sanitizeId(`shift-${Date.now()}`);
  const path = `shifts/${shiftId}`;
  const boundedFacilities = stripUndefined(params.facilities.slice(0, 25));
  const boundedPatients = stripUndefined(params.patients.slice(0, 60));
  const boundedFormats = params.sourceFormats.slice(0, 5);
  const safeLabel = params.shiftLabel.trim().slice(0, 120) || 'Saved ICU Shift';
  const boundedTransfers = sanitizeTransferStatuses(params.transferStatuses);

  try {
    const ref = doc(db, 'shifts', shiftId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        shiftLabel: safeLabel,
        facilities: boundedFacilities,
        patients: boundedPatients,
        transferStatuses: boundedTransfers,
        facilityCount: boundedFacilities.length,
        patientCount: boundedPatients.length,
        criticalCount: Math.min(60, Math.max(0, params.criticalCount)),
        highCount: Math.min(60, Math.max(0, params.highCount)),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        shiftLabel: safeLabel,
        status: 'active',
        sourceFormats: boundedFormats,
        facilityCount: boundedFacilities.length,
        patientCount: boundedPatients.length,
        criticalCount: Math.min(60, Math.max(0, params.criticalCount)),
        highCount: Math.min(60, Math.max(0, params.highCount)),
        redactionCount: Math.min(500, Math.max(0, params.redactionCount)),
        facilities: boundedFacilities,
        patients: boundedPatients,
        transferStatuses: boundedTransfers,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return shiftId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const VALID_TRANSFER_STATUSES: ReadonlySet<string> = new Set([
  'PROPOSED',
  'ACCEPTED',
  'IN_TRANSIT',
  'COMPLETED',
  'DEFERRED',
]);

function sanitizeTransferStatuses(
  raw: Record<string, TransferStatus> | undefined
): Record<string, TransferStatus> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, TransferStatus> = {};
  let count = 0;
  for (const [key, val] of Object.entries(raw)) {
    if (count >= 60) break;
    if (key.length > 0 && key.length <= 120 && VALID_TRANSFER_STATUSES.has(val)) {
      out[key] = val;
      count++;
    }
  }
  return out;
}

export async function updateShiftTransferStatuses(
  shiftId: string,
  transferStatuses: Record<string, TransferStatus>
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const path = `shifts/${shiftId}`;
  try {
    await updateDoc(doc(db, 'shifts', shiftId), {
      transferStatuses: sanitizeTransferStatuses(transferStatuses),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadShiftById(shiftId: string): Promise<SavedShiftDocument | null> {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;
  const path = `shifts/${shiftId}`;
  try {
    const snap = await getDoc(doc(db, 'shifts', shiftId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      ownerId: String(data.ownerId ?? uid),
      shiftLabel: String(data.shiftLabel ?? 'Saved ICU Shift'),
      status: data.status === 'archived' ? 'archived' : 'active',
      sourceFormats: Array.isArray(data.sourceFormats) ? (data.sourceFormats as InputFormat[]) : ['JSON'],
      facilityCount: Number(data.facilityCount ?? 0),
      patientCount: Number(data.patientCount ?? 0),
      criticalCount: Number(data.criticalCount ?? 0),
      highCount: Number(data.highCount ?? 0),
      redactionCount: Number(data.redactionCount ?? 0),
      facilities: Array.isArray(data.facilities) ? (data.facilities as FacilityRecord[]) : [],
      patients: Array.isArray(data.patients) ? (data.patients as PatientRecord[]) : [],
      transferStatuses: sanitizeTransferStatuses(
        data.transferStatuses as Record<string, TransferStatus> | undefined
      ),
      updatedAtIso: tsToIso(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function archiveShift(shiftId: string): Promise<void> {
  const path = `shifts/${shiftId}`;
  try {
    await updateDoc(doc(db, 'shifts', shiftId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShift(shiftId: string): Promise<void> {
  const path = `shifts/${shiftId}`;
  try {
    await deleteDoc(doc(db, 'shifts', shiftId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadBedAudits(shiftId: string): Promise<Record<string, BedAuditDoc>> {
  const uid = auth.currentUser?.uid;
  if (!uid) return {};
  const path = `shifts/${shiftId}/bedAudits`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(60)
    );
    const snap = await getDocs(q);
    const map: Record<string, BedAuditDoc> = {};
    for (const d of snap.docs) {
      const data = d.data();
      const key = `${data.facilityId}::${data.bedToken}`;
      map[key] = {
        ownerId: String(data.ownerId ?? uid),
        shiftId: String(data.shiftId ?? shiftId),
        facilityId: String(data.facilityId ?? ''),
        bedToken: String(data.bedToken ?? ''),
        spo2Scale2: Boolean(data.spo2Scale2),
        pharmacistReviewed: Boolean(data.pharmacistReviewed),
        pharmacistNote: String(data.pharmacistNote ?? ''),
        checkedActionIds: Array.isArray(data.checkedActionIds)
          ? (data.checkedActionIds as string[]).slice(0, 25)
          : [],
        liveOverride:
          data.liveOverride && typeof data.liveOverride === 'object'
            ? (data.liveOverride as BedLiveOverride)
            : null,
      };
    }
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertBedAudit(
  shiftId: string,
  audit: Omit<BedAuditDoc, 'ownerId' | 'shiftId'>
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const bedId = makeBedAuditId(audit.facilityId, audit.bedToken);
  const path = `shifts/${shiftId}/bedAudits/${bedId}`;
  try {
    const ref = doc(db, 'shifts', shiftId, 'bedAudits', bedId);
    const snap = await getDoc(ref);
    const boundedIds = audit.checkedActionIds.slice(0, 25);
    const safeNote = audit.pharmacistNote.slice(0, 400);
    const sanitizedOverride =
      audit.liveOverride && typeof audit.liveOverride === 'object'
        ? stripUndefined(audit.liveOverride)
        : undefined;
    if (snap.exists()) {
      const updatePayload: Record<string, unknown> = {
        spo2Scale2: Boolean(audit.spo2Scale2),
        pharmacistReviewed: Boolean(audit.pharmacistReviewed),
        pharmacistNote: safeNote,
        checkedActionIds: boundedIds,
        updatedAt: serverTimestamp(),
      };
      if (sanitizedOverride) {
        updatePayload.liveOverride = sanitizedOverride;
      } else if (audit.liveOverride === null) {
        updatePayload.liveOverride = deleteField();
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        ownerId: uid,
        shiftId,
        facilityId: audit.facilityId.slice(0, 32),
        bedToken: audit.bedToken.slice(0, 32),
        spo2Scale2: Boolean(audit.spo2Scale2),
        pharmacistReviewed: Boolean(audit.pharmacistReviewed),
        pharmacistNote: safeNote,
        checkedActionIds: boundedIds,
        updatedAt: serverTimestamp(),
      };
      if (sanitizedOverride) {
        createPayload.liveOverride = sanitizedOverride;
      }
      await setDoc(ref, createPayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
