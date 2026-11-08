'use client';
import { useCallback, useState } from 'react';
import { apiClient } from '../lib/api-client';
import type { CounsellorProfile, CounsellorProfileUpdate } from '../app/counsellor/profile-options';

/**
 * The student profile as the AI Counsellor sees it (exam, rank, category,
 * branches, location, budget, interests). Reads and writes the same User
 * fields onboarding and the profile page use, via /ai-counsellor/profile.
 */
export function useCounsellorProfile(token: string | null) {
  const [profile, setProfile] = useState<CounsellorProfile | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      setProfile(await apiClient.get<CounsellorProfile>('/ai-counsellor/profile', token));
    } catch {
      // The chat works without a profile; personalisation just asks for details instead.
    } finally {
      setLoading(false);
    }
  }, [token]);

  /** Saves a partial update. List fields from chat are merged with what's already saved. */
  const save = useCallback(async (update: CounsellorProfileUpdate, options: { merge?: boolean } = { merge: true }) => {
    if (!token) throw new Error('Sign in to save your profile.');
    const body: CounsellorProfileUpdate = { ...update };
    if (options.merge && profile) {
      if (update.preferredBranches) body.preferredBranches = Array.from(new Set([...update.preferredBranches, ...profile.preferredBranches])).slice(0, 8);
      if (update.preferredLocations) body.preferredLocations = Array.from(new Set([...update.preferredLocations, ...profile.preferredLocations])).slice(0, 6);
    }
    const next = await apiClient.patch<CounsellorProfile>('/ai-counsellor/profile', body, token);
    setProfile(next);
    return next;
  }, [token, profile]);

  return { profile, loading, load, save };
}
