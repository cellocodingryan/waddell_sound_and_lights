export type PackageDocumentItem = {
  name: string;
  quantity: number;
  unit_price_cents: number;
  total_cents: number;
};
export type DocumentLine = {
  kind: "labor" | "labor_bonus" | "equipment";
  quantity: number;
  description: string;
  unit_price_cents: number;
  total_cents: number;
  is_sub_item?: boolean;
  is_package_item?: boolean;
  hide_price?: boolean;
  package_items?: PackageDocumentItem[];
};
export function getDocumentDisplayLines(lines: DocumentLine[], packagePricing?: "package" | "items"): DocumentLine[];
