export interface ProductIdentity {
  readonly name: string;
}

export interface ApiInformation extends ProductIdentity {
  readonly version: string;
}
