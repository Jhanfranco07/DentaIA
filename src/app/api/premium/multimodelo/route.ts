import { analisisMultimodelo, disponibilidadMultimodelo } from "@/features/multimodelo/servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// El proveedor corta a los 45 s; 60 s es el máximo compatible con todos los planes de Vercel.
export const maxDuration = 60;

export const GET = disponibilidadMultimodelo;
export const POST = analisisMultimodelo;
