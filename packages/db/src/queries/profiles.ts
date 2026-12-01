import { eq } from 'drizzle-orm';
import type { Db } from '../client';
import { profiles } from '../schema';

export type Profile = {
  profileText: string;
  keywords: string[];
  excludeTerms: string[];
  minScore: number;
  alertsPaused: boolean;
};

export async function getProfile(
  db: Db,
  userId: string,
): Promise<Profile | null> {
  const [p] = await db
    .select({
      profileText: profiles.profileText,
      keywords: profiles.keywords,
      excludeTerms: profiles.excludeTerms,
      minScore: profiles.minScore,
      alertsPaused: profiles.alertsPaused,
    })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return p ?? null;
}

/** Creates or updates the profile. Omitted excludeTerms/minScore keep stored values; alerts_paused is never touched. */
export async function upsertProfile(
  db: Db,
  userId: string,
  p: {
    profileText: string;
    keywords: string[];
    excludeTerms?: string[];
    minScore?: number;
  },
): Promise<void> {
  const row = {
    profileText: p.profileText,
    keywords: p.keywords,
    ...(p.excludeTerms && { excludeTerms: p.excludeTerms }),
    ...(p.minScore !== undefined && { minScore: p.minScore }),
    updatedAt: new Date(),
  };
  await db
    .insert(profiles)
    .values({ userId, ...row })
    .onConflictDoUpdate({ target: profiles.userId, set: row });
}
