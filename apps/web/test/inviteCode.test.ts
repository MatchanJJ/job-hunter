import { describe, expect, it } from 'vitest';
import { formatInvite, isInviteCode } from '../src/lib/inviteCode';

describe('invite code input', () => {
  it('formats as you type', () => {
    expect(formatInvite('k7qm')).toBe('K7QM');
    expect(formatInvite('k7qm4')).toBe('K7QM-4');
    expect(formatInvite('k7qm-4xpd')).toBe('K7QM-4XPD');
    expect(formatInvite(' k7 qm 4x pd ')).toBe('K7QM-4XPD');
    expect(formatInvite('K7QM-4XPDEXTRA')).toBe('K7QM-4XPD');
    expect(formatInvite('k7qo-4xpl')).toBe('K7Q0-4XP1');
  });

  it('only a full code is ready', () => {
    expect(isInviteCode('K7QM-4XPD')).toBe(true);
    expect(isInviteCode('K7QM-4XP')).toBe(false);
    expect(isInviteCode('')).toBe(false);
    // I, L, O and U are never in a code.
    expect(isInviteCode('K7QM-4XPO')).toBe(false);
  });
});
