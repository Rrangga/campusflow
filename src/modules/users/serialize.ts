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
  settings: { notify24h: boolean; notify3h: boolean; notifyDailyDigest: boolean };
  calendarFeedEnabled: boolean;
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
    settings: { notify24h: u.notify24h, notify3h: u.notify3h, notifyDailyDigest: u.notifyDailyDigest },
    calendarFeedEnabled: Boolean(u.icsToken),
    createdAt: u.createdAt.toISOString(),
  };
}
