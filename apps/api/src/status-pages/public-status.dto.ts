export const PublicComponentState = {
  OPERATIONAL: "Operational",
  DISRUPTED: "Disrupted",
  MAINTENANCE: "Maintenance",
  UNKNOWN: "Unknown",
} as const;

export type PublicComponentState =
  (typeof PublicComponentState)[keyof typeof PublicComponentState];

export const PublicComponentNotice = {
  INVESTIGATING: "Investigating recent failures",
} as const;

export type PublicComponentNotice =
  (typeof PublicComponentNotice)[keyof typeof PublicComponentNotice] | null;

export interface PublicStatusComponentSource {
  publicName: string;
  position: number;
  state: PublicComponentState;
  notice: PublicComponentNotice;
  observedAt: Date | null;
}

export interface PublicStatusPageSource {
  slug: string;
  title: string;
  description: string;
  publishedAt: Date;
  state: PublicComponentState;
  dataFreshness: Date;
  region: string | null;
  components: readonly PublicStatusComponentSource[];
}

export interface PublicStatusComponentDto {
  name: string;
  state: PublicComponentState;
  notice: PublicComponentNotice;
  observedAt: string | null;
}

export interface PublicStatusPageDto {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  state: PublicComponentState;
  dataFreshness: string;
  region: string | null;
  components: PublicStatusComponentDto[];
}

/**
 * The only boundary allowed to construct visitor-facing status page output.
 * Every field is copied explicitly; extra source properties are never spread.
 */
export function buildPublicStatusPageDto(
  source: PublicStatusPageSource,
): PublicStatusPageDto {
  return {
    slug: source.slug,
    title: source.title,
    description: source.description,
    publishedAt: source.publishedAt.toISOString(),
    state: source.state,
    dataFreshness: source.dataFreshness.toISOString(),
    region: source.region,
    components: [...source.components]
      .sort((left, right) => left.position - right.position)
      .map((component) => ({
        name: component.publicName,
        state: component.state,
        notice: component.notice,
        observedAt: component.observedAt?.toISOString() ?? null,
      })),
  };
}

export type PublicIncidentUpdateType =
  "OPENED" | "ACKNOWLEDGED" | "UPDATE" | "RECOVERY_STARTED" | "RESOLVED";

export interface PublicIncidentUpdateSource {
  type: PublicIncidentUpdateType;
  text: string | null;
  createdAt: Date;
}

export interface PublicIncidentSource {
  id: string;
  componentName: string;
  startedAt: Date;
  resolvedAt: Date | null;
  updates: readonly PublicIncidentUpdateSource[];
}

export interface PublicIncidentUpdateDto {
  type: PublicIncidentUpdateType;
  text: string | null;
  createdAt: string;
}

export interface PublicIncidentDto {
  id: string;
  title: string;
  startedAt: string;
  resolvedAt: string | null;
  updates: PublicIncidentUpdateDto[];
}

/**
 * The only boundary allowed to construct visitor-facing incident output.
 * Only explicitly published (PUBLIC-visibility) updates ever reach this
 * function; monitor identity, URLs, and private notes are never sourced.
 */
export function buildPublicIncidentDto(
  source: PublicIncidentSource,
): PublicIncidentDto {
  return {
    id: source.id,
    title: `${source.componentName} disruption`,
    startedAt: source.startedAt.toISOString(),
    resolvedAt: source.resolvedAt?.toISOString() ?? null,
    updates: [...source.updates]
      .sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      )
      .map((update) => ({
        type: update.type,
        text: update.text,
        createdAt: update.createdAt.toISOString(),
      })),
  };
}
