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
