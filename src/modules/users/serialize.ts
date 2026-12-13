import type { User } from '../../db/schema.js';

export interface PublicUser {
  id: string;
  name: string;
  nim: string | null;
  email: string;
  studyProgram: string | null;
  faculty: string | null;
  university: string | null;
  semester: number | null;
  classGroup: string | null;
  role: User['role'];
  timezone: string;
  whatsapp: string | null;
  avatarUrl: string | null;
  settings: { notify24h: boolean; notify3h: boolean; notifyDailyDigest: boolean };
  calendarFeedEnabled: boolean;
  hasPassword: boolean;
  emailVerified: boolean;
  onboarded: boolean;
  createdAt: string;
}

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    name: u.name,
    nim: u.nim,
    email: u.email,
    studyProgram: u.studyProgram,
    faculty: u.faculty,
    university: u.university,
    semester: u.semester,
    classGroup: u.classGroup,
    role: u.role,
    timezone: u.timezone,
    whatsapp: u.whatsapp,
    avatarUrl: u.avatarUpdatedAt ? `/api/users/${u.id}/avatar?v=${u.avatarUpdatedAt.getTime()}` : null,
    settings: { notify24h: u.notify24h, notify3h: u.notify3h, notifyDailyDigest: u.notifyDailyDigest },
    calendarFeedEnabled: Boolean(u.icsToken),
    hasPassword: u.passwordHash !== null,
    emailVerified: u.emailVerifiedAt !== null,
    onboarded: u.onboardedAt !== null,
    createdAt: u.createdAt.toISOString(),
  };
}
