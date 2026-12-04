import data from './profile-presets.json';

/**
 * Perfiles de configuración. Un perfil es un conjunto de valores por defecto; cualquier
 * variable que el usuario defina en su .env gana sobre el perfil. Los valores están en
 * profile-presets.json (lo lee también scripts/doctor.mjs) y salen de las corridas de
 * docs/evaluation/MODEL_BENCHMARK.md, no de la intuición.
 */
export type ProfileName = 'rapido' | 'equilibrado';

export interface Profile {
  label: string;
  description: string;
  /** Sin evidencia suficiente de que mejore algo: se ofrece, pero se dice. */
  experimental: boolean;
  settings: Record<string, string>;
}

export const DEFAULT_PROFILE: ProfileName = 'equilibrado';

export const PROFILES = data as Record<ProfileName, Profile>;

export function isProfileName(value: string | undefined): value is ProfileName {
  return value !== undefined && value in PROFILES;
}

export function activeProfile(
  env: Record<string, string | undefined> = process.env,
): ProfileName {
  return isProfileName(env.PROFILE) ? env.PROFILE : DEFAULT_PROFILE;
}

/** Valores del perfil elegido en PROFILE (o el predeterminado si falta o es desconocido). */
export function profileDefaults(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  return PROFILES[activeProfile(env)].settings;
}

/**
 * Completa `env` con los valores del perfil, solo para las variables que ni el entorno ni
 * el .env (`fileValues`) definen. Se llama al arrancar, antes de que Nest lea la
 * configuración. (ConfigModule "load" no sirve: sus valores pisan al entorno.)
 */
export function applyProfileDefaults(
  env: Record<string, string | undefined>,
  fileValues: Record<string, string> = {},
) {
  const profile = activeProfile({ ...fileValues, ...env });
  for (const [key, value] of Object.entries(PROFILES[profile].settings)) {
    if (env[key] === undefined && fileValues[key] === undefined) {
      env[key] = value;
    }
  }
  return profile;
}
