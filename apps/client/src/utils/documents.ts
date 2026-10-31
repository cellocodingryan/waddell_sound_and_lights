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

// Format the preview and browser print view while preserving package totals.
export function getDocumentDisplayLines(lines: DocumentLine[], packagePricing: "package" | "items" = "package"): DocumentLine[] {
  return lines.flatMap((line): DocumentLine[] => {
    if (packagePricing !== "items" || !line.package_items?.length) return [line];
    const { package_items: items, ...parent } = line;
    const details: DocumentLine[] = items.map((item) => ({
      kind: "equipment",
      description: item.name,
      quantity: item.quantity,
      unit_price_cents: item.unit_price_cents,
      total_cents: item.total_cents,
      is_package_item: true,
    }));
    const adjustment = line.total_cents - details.reduce((total, item) => total + item.total_cents, 0);
    const adjustmentLines: DocumentLine[] = adjustment ? [{
      kind: "equipment",
      description: adjustment < 0 ? "Package discount" : "Package price adjustment",
      quantity: 0,
      unit_price_cents: 0,
      total_cents: adjustment,
      is_sub_item: true,
    }] : [];
    return [{ ...parent, total_cents: 0, hide_price: true }, ...details, ...adjustmentLines];
  });
}
