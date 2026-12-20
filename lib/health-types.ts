import type { LifeMessage } from './living-store';

export const healthKinds = ['sleep', 'activity', 'period', 'food', 'medicine', 'feeling'] as const;
export type HealthKind = typeof healthKinds[number];
export type HealthPermission = HealthKind | 'training';
export type NutritionKey = 'calories' | 'protein' | 'carbs' | 'fat';
export type NutritionTargets = Partial<Record<NutritionKey, number>>;
export type Note = { id: string; date: string; note: string; updatedAt: string };
export type HealthRecord = Note & (
  | { kind: 'sleep'; start: string; end: string; minutes: number; feeling: string }
  | { kind: 'activity'; title: string; time: string; minutes: number; intensity: string; steps?: number; calories?: number }
  | ({ kind: 'food'; meal: string; time?: string; photo?: string } & NutritionTargets)
  | { kind: 'medicine'; itemId: string; title: string; time: string; dose: string }
  | { kind: 'feeling'; tags: string[] }
);
export type Exercise = { name: string; sets: number; reps: string };
export type TrainingPlan = { title: string; date: string; exercises: Exercise[] };
export type TrainingSet = { weight?: number; reps?: number; done: boolean };
export type TrainingExercise = { name: string; target?: string; sets: TrainingSet[] };
export type TrainingLog = Note & { title: string; minutes: number; exercises: TrainingExercise[]; source: 'manual' | 'session'; rpe?: number };
export type ActiveTraining = {
  id: string; title: string; date: string; exercises: TrainingExercise[]; index: number;
  start: number; lastResume: number; elapsed: number; status: 'active' | 'paused'; restUntil?: number; restRemaining?: number;
};
export type CoachMessage = LifeMessage & { plan?: TrainingPlan };
export type HealthSettings = {
  characterId: string; grants: Record<string, HealthPermission[]>; regularChat: Record<string, boolean>;
  theme: 'auto' | 'light' | 'dark'; palette: 'guava' | 'citrus'; hidden: HealthPermission[];
  goals: Partial<Record<'steps' | 'minutes' | 'calories', number>>;
  nutrition?: NutritionTargets;
  displayDeviceSource?: 'health-connect' | 'xiaomi';
  supervision: 'gentle' | 'balanced' | 'strict'; paused: boolean;
  reminders: boolean; reminderDays: number; voice: boolean;
  proactiveSince?: string;
};
export type HealthData = {
  records: HealthRecord[]; plans: TrainingPlan[]; logs: TrainingLog[]; session?: ActiveTraining;
  resultId?: string; threads: Record<string, CoachMessage[]>; readAt: Record<string, string>;
  contextSince?: Record<string, string>;
  observations: Record<string, { text: string; at: string }>;
  lastReminder?: string;
  proactive?: Record<string, { sentAt: number; keys: string[] }>;
  settings: HealthSettings;
};
