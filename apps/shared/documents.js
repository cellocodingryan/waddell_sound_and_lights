// Pricing here changes presentation only; the agreed package total is preserved.
export function getDocumentDisplayLines(lines, packagePricing = "package") {
  return lines.flatMap((line) => {
    if (packagePricing !== "items" || !line.package_items?.length) return [line];
    const { package_items: items, ...parent } = line;
    const details = items.map((item) => ({
      kind: "equipment",
      description: item.name,
      quantity: item.quantity,
      unit_price_cents: item.unit_price_cents,
      total_cents: item.total_cents,
      is_package_item: true,
    }));
    const adjustment = line.total_cents - details.reduce((total, item) => total + item.total_cents, 0);
    return [
      { ...parent, total_cents: 0, hide_price: true },
      ...details,
      ...(adjustment ? [{
        kind: "equipment",
        description: adjustment < 0 ? "Package discount" : "Package price adjustment",
        quantity: 0,
        unit_price_cents: 0,
        total_cents: adjustment,
        is_sub_item: true,
      }] : []),
    ];
  });
}
