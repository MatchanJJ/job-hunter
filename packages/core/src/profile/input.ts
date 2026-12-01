import { z } from 'zod';
import { normalizeKeyword } from '../keywords/plan';

const terms = (min: number, max: number) =>
  z
    .array(z.string().max(100))
    .transform((a) => [...new Set(a.map(normalizeKeyword).filter(Boolean))])
    .pipe(z.array(z.string()).min(min).max(max));

export const ProfileInput = z.object({
  profileText: z.string().trim().min(20).max(4000),
  keywords: terms(1, 5),
  excludeTerms: terms(0, 20),
  minScore: z.number().int().min(50).max(95),
});
export type ProfileInput = z.infer<typeof ProfileInput>;

export const PROFILE_TEMPLATE =
  "I'm a [course/year] at [school]. Skills: [your stack]. Projects: [1–3 projects]. Available [X] hours/week, [days/times, PH time]. Looking for: [remote part-time / internship / junior] roles in [areas]. Minimum pay: [amount]. Not interested in: [e.g. cold calling, data entry].";
