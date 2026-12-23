import {
  collection,
  deleteDoc,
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
} from 'firebase/firestore';
import {
  LIMITS,
  type Opportunity,
  type SavedOpportunity,
  type SavedStatus,
  type UserRequirements,
  type WorkflowRun,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

function clip(value: string | undefined, maxLen: number): string {
  return (value ?? '').toString().trim().slice(0, maxLen);
}

function clipList(values: string[] | undefined, maxItems: number, maxLen = 120): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => String(v ?? '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return clean || `item-${Date.now()}`;
}

export function normalizePreferencesPayload(uid: string, req: UserRequirements) {
  return {
    ownerId: uid,
    roles: clipList(req.roles, LIMITS.roles, 80),
    skills: clipList(req.skills, LIMITS.skills, 60),
    excludedKeywords: clipList(req.excludedKeywords, LIMITS.excludedKeywords, 60),
    opportunityTypes: clipList(req.opportunityTypes, 10, 30),
    workModes: clipList(req.workModes, 10, 30),
    locations: clipList(req.locations, LIMITS.locations, 80),
    graduationYear: clip(req.graduationYear, LIMITS.graduationYear),
    major: clip(req.major, LIMITS.major),
    minStipend: clip(req.minStipend, LIMITS.minStipend),
    watchUrls: clipList(req.watchUrls, LIMITS.watchUrls, 300),
    reminderEnabled: Boolean(req.reminderEnabled),
    reminderTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(req.reminderTime) ? req.reminderTime : '09:00',
    reminderTimezone: clip(req.reminderTimezone, LIMITS.timezone),
    activeChannels: clipList(req.activeChannels, 5, 20),
    browserNotifications: Boolean(req.browserNotifications),
    lastCheckedAt: clip(req.lastCheckedAt, 40),
  };
}

export function normalizeSavedPayload(uid: string, opp: SavedOpportunity) {
  const id = sanitizeId(opp.id);
  return {
    id,
    ownerId: uid,
    title: clip(opp.title, LIMITS.title) || 'Untitled Opportunity',
    company: clip(opp.company, LIMITS.company) || 'Unknown Organization',
    type: opp.type,
    location: clip(opp.location, LIMITS.location),
    workMode: opp.workMode,
    stipend: clip(opp.stipend, LIMITS.stipend),
    deadline: clip(opp.deadline, LIMITS.deadline),
    summary: clip(opp.summary, LIMITS.summary),
    eligibility: clip(opp.eligibility, LIMITS.eligibility),
    skills: clipList(opp.skills, LIMITS.oppSkills, 60),
    sourceUrl: clip(opp.sourceUrl, LIMITS.sourceUrl),
    sourceName: clip(opp.sourceName, LIMITS.sourceName),
    sourceMethod: opp.sourceMethod,
    matchScore: Math.max(0, Math.min(100, Math.round(Number(opp.matchScore) || 0))),
    matchReasons: clipList(opp.matchReasons, LIMITS.matchReasons, 140),
    status: opp.status,
    notes: clip(opp.notes, LIMITS.notes),
    reminderDate: clip(opp.reminderDate, 40),
    discoveredAt: clip(opp.discoveredAt, 40),
  };
}

export function normalizeDiscoveredPayload(uid: string, opp: Opportunity) {
  const id = sanitizeId(opp.id);
  return {
    id,
    ownerId: uid,
    title: clip(opp.title, LIMITS.title) || 'Untitled Opportunity',
    company: clip(opp.company, LIMITS.company) || 'Unknown Organization',
    type: opp.type,
    location: clip(opp.location, LIMITS.location),
    workMode: opp.workMode,
    stipend: clip(opp.stipend, LIMITS.stipend),
    deadline: clip(opp.deadline, LIMITS.deadline),
    summary: clip(opp.summary, LIMITS.summary),
    eligibility: clip(opp.eligibility, LIMITS.eligibility),
    skills: clipList(opp.skills, LIMITS.oppSkills, 60),
    sourceUrl: clip(opp.sourceUrl, LIMITS.sourceUrl),
    sourceName: clip(opp.sourceName, LIMITS.sourceName),
    sourceMethod: opp.sourceMethod,
    matchScore: Math.max(0, Math.min(100, Math.round(Number(opp.matchScore) || 0))),
    matchReasons: clipList(opp.matchReasons, LIMITS.matchReasons, 140),
    discoveredAt: clip(opp.discoveredAt, 40),
    isNew: Boolean(opp.isNew),
  };
}

export async function loadUserDataFromFirestore(uid: string): Promise<{
  preferences: UserRequirements | null;
  saved: SavedOpportunity[];
  discovered: Opportunity[];
  runs: WorkflowRun[];
}> {
  const prefsPath = `users/${uid}/profile/preferences`;
  const savedPath = `users/${uid}/savedOpportunities`;
  const oppPath = `users/${uid}/opportunities`;
  const runsPath = `users/${uid}/workflowRuns`;

  let preferences: UserRequirements | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'profile', 'preferences'));
    if (snap.exists()) {
      const d = snap.data();
      preferences = {
        roles: d.roles ?? [],
        skills: d.skills ?? [],
        excludedKeywords: d.excludedKeywords ?? [],
        opportunityTypes: d.opportunityTypes ?? ['internship', 'new-grad'],
        workModes: d.workModes ?? ['remote', 'hybrid'],
        locations: d.locations ?? [],
        graduationYear: d.graduationYear ?? '',
        major: d.major ?? '',
        minStipend: d.minStipend ?? '',
        watchUrls: d.watchUrls ?? [],
        reminderEnabled: Boolean(d.reminderEnabled),
        reminderTime: d.reminderTime ?? '09:00',
        reminderTimezone: d.reminderTimezone ?? 'UTC',
        activeChannels: d.activeChannels ?? ['search', 'crawl'],
        browserNotifications: Boolean(d.browserNotifications),
        lastCheckedAt: d.lastCheckedAt ?? '',
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, prefsPath);
  }

  let saved: SavedOpportunity[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'savedOpportunities'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    saved = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: d.id,
        title: d.title,
        company: d.company,
        type: d.type,
        location: d.location ?? '',
        workMode: d.workMode,
        stipend: d.stipend ?? '',
        deadline: d.deadline ?? '',
        summary: d.summary ?? '',
        eligibility: d.eligibility ?? '',
        skills: d.skills ?? [],
        sourceUrl: d.sourceUrl ?? '',
        sourceName: d.sourceName ?? '',
        sourceMethod: d.sourceMethod,
        matchScore: d.matchScore ?? 0,
        matchReasons: d.matchReasons ?? [],
        discoveredAt: d.discoveredAt ?? '',
        status: d.status ?? 'saved',
        notes: d.notes ?? '',
        reminderDate: d.reminderDate ?? '',
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, savedPath);
  }

  let discovered: Opportunity[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'opportunities'),
      where('ownerId', '==', uid),
      orderBy('matchScore', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    discovered = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: d.id,
        title: d.title,
        company: d.company,
        type: d.type,
        location: d.location ?? '',
        workMode: d.workMode,
        stipend: d.stipend ?? '',
        deadline: d.deadline ?? '',
        summary: d.summary ?? '',
        eligibility: d.eligibility ?? '',
        skills: d.skills ?? [],
        sourceUrl: d.sourceUrl ?? '',
        sourceName: d.sourceName ?? '',
        sourceMethod: d.sourceMethod,
        matchScore: d.matchScore ?? 0,
        matchReasons: d.matchReasons ?? [],
        discoveredAt: d.discoveredAt ?? '',
        isNew: Boolean(d.isNew),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, oppPath);
  }

  let runs: WorkflowRun[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'workflowRuns'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    runs = snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        runId: d.runId,
        trigger: d.trigger,
        status: d.status,
        channelsUsed: d.channelsUsed ?? [],
        queriesRun: d.queriesRun ?? 0,
        urlsCrawled: d.urlsCrawled ?? 0,
        totalFound: d.totalFound ?? 0,
        newMatched: d.newMatched ?? 0,
        summary: d.summary ?? '',
        startedAt: d.startedAt ?? '',
        completedAt: d.completedAt ?? '',
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, runsPath);
  }

  return { preferences, saved, discovered, runs };
}

export async function savePreferencesToFirestore(uid: string, req: UserRequirements): Promise<void> {
  const path = `users/${uid}/profile/preferences`;
  const ref = doc(db, 'users', uid, 'profile', 'preferences');
  const payload = normalizePreferencesPayload(uid, req);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const { ownerId: _ownerId, ...mutableFields } = payload;
      await updateDoc(ref, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertSavedOpportunity(uid: string, opp: SavedOpportunity): Promise<void> {
  const payload = normalizeSavedPayload(uid, opp);
  const path = `users/${uid}/savedOpportunities/${payload.id}`;
  const ref = doc(db, 'users', uid, 'savedOpportunities', payload.id);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        status: payload.status,
        notes: payload.notes,
        reminderDate: payload.reminderDate,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateSavedOpportunityMeta(
  uid: string,
  oppId: string,
  updates: { status: SavedStatus; notes: string; reminderDate: string }
): Promise<void> {
  const id = sanitizeId(oppId);
  const path = `users/${uid}/savedOpportunities/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'savedOpportunities', id), {
      status: updates.status,
      notes: clip(updates.notes, LIMITS.notes),
      reminderDate: clip(updates.reminderDate, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeSavedOpportunity(uid: string, oppId: string): Promise<void> {
  const id = sanitizeId(oppId);
  const path = `users/${uid}/savedOpportunities/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedOpportunities', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function persistDiscoveredOpportunities(uid: string, items: Opportunity[]): Promise<void> {
  // Keep writes bounded to avoid quota spikes
  const batchSlice = items.slice(0, 15);
  for (const item of batchSlice) {
    const payload = normalizeDiscoveredPayload(uid, item);
    const path = `users/${uid}/opportunities/${payload.id}`;
    const ref = doc(db, 'users', uid, 'opportunities', payload.id);
    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(ref, {
          isNew: payload.isNew,
          matchScore: payload.matchScore,
          matchReasons: payload.matchReasons,
          deadline: payload.deadline,
          stipend: payload.stipend,
          summary: payload.summary,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

export async function logWorkflowRun(uid: string, run: WorkflowRun): Promise<void> {
  const runId = sanitizeId(run.runId);
  const path = `users/${uid}/workflowRuns/${runId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'workflowRuns', runId), {
      runId,
      ownerId: uid,
      trigger: run.trigger,
      status: run.status,
      channelsUsed: clipList(run.channelsUsed, 5, 20),
      queriesRun: Math.max(0, Math.min(100, Math.round(run.queriesRun))),
      urlsCrawled: Math.max(0, Math.min(100, Math.round(run.urlsCrawled))),
      totalFound: Math.max(0, Math.min(500, Math.round(run.totalFound))),
      newMatched: Math.max(0, Math.min(500, Math.round(run.newMatched))),
      summary: clip(run.summary, LIMITS.runSummary),
      startedAt: clip(run.startedAt, 40),
      completedAt: clip(run.completedAt, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
