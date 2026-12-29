import { z } from 'zod';

export const itemNameSchema = z.string().trim().min(1).max(200);
export const listNameSchema = z.string().trim().min(1).max(120);
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const passwordSchema = z.string().min(8).max(128);
export const inviteRoleSchema = z.enum(['editor', 'viewer']);

export type Role = 'owner' | 'editor' | 'viewer';
