export type EntornoFlujosAdmin = {
  NODE_ENV?: string;
  VERCEL?: string;
  VERCEL_ENV?: string;
  VERCEL_GIT_COMMIT_REF?: string;
  DENTAIA_ADMIN_WORKFLOWS_ENABLED?: string;
  DENTAIA_ADMIN_WORKFLOWS_PRODUCTION_ENABLED?: string;
};

/** Production exige opt-in adicional y despliegue de main. La autorización AAL2 sigue en servidor/SQL. */
export function entornoAdministrativoDeEscrituraPermitido(env: EntornoFlujosAdmin): boolean {
  const local = env.NODE_ENV === "development" && !env.VERCEL && !env.VERCEL_ENV;
  const preview = env.VERCEL === "1" && env.VERCEL_ENV === "preview" && env.VERCEL_GIT_COMMIT_REF === "develop";
  const production = env.VERCEL === "1" && env.VERCEL_ENV === "production" && env.VERCEL_GIT_COMMIT_REF === "main"
    && env.DENTAIA_ADMIN_WORKFLOWS_PRODUCTION_ENABLED === "true";
  return local || preview || production;
}

export function flujosAdministrativosHabilitados(env: EntornoFlujosAdmin): boolean {
  return env.DENTAIA_ADMIN_WORKFLOWS_ENABLED === "true" && entornoAdministrativoDeEscrituraPermitido(env);
}
