export type VerificationInventoryItem = {
  id: string;
  name: string;
  barcodes: string[];
  total_quantity: number;
  is_container: boolean;
  contents: { inventory_item_id: string; quantity: number }[];
};

export type VerificationScan = { barcode: string; itemId: string | null; name: string };

export type InventoryVerification = {
  title: string;
  scope: "inventory" | "item" | "container";
  expected: { id: string; name: string; quantity: number }[];
  catalog: VerificationInventoryItem[];
  scans: VerificationScan[];
};

export function createInventoryVerification(catalog: VerificationInventoryItem[], targetId?: string): InventoryVerification {
  const target = catalog.find((item) => item.id === targetId);
  const expected = new Map<string, { id: string; name: string; quantity: number }>();
  const add = (item: VerificationInventoryItem, quantity: number) => {
    const entry = expected.get(item.id);
    expected.set(item.id, { id: item.id, name: item.name, quantity: (entry?.quantity ?? 0) + quantity });
  };
  const contents = (container: VerificationInventoryItem, quantity: number, ancestors: Set<string>) => {
    if (ancestors.has(container.id)) return;
    const path = new Set([...ancestors, container.id]);
    for (const relation of container.contents) {
      const item = catalog.find((entry) => entry.id === relation.inventory_item_id);
      if (!item || path.has(item.id)) continue;
      const count = quantity * relation.quantity;
      add(item, count);
      if (item.is_container) contents(item, count, path);
    }
  };

  if (target?.is_container) contents(target, 1, new Set());
  else if (target) add(target, target.total_quantity);
  else catalog.filter((item) => !item.is_container).forEach((item) => add(item, item.total_quantity));

  return {
    title: target?.is_container ? `Verify contents: ${target.name}` : target ? `Verify inventory: ${target.name}` : "Verify inventory",
    scope: target?.is_container ? "container" : target ? "item" : "inventory",
    expected: [...expected.values()].sort((a, b) => a.name.localeCompare(b.name)),
    catalog,
    scans: [],
  };
}

export function verificationRows(verification: InventoryVerification) {
  const rows = new Map(verification.expected.map((item) => [item.id, { ...item, counted: 0 }]));
  for (const scan of verification.scans) {
    const id = scan.itemId ?? `unknown:${scan.barcode}`;
    const row = rows.get(id) ?? { id, name: scan.name, quantity: 0, counted: 0 };
    rows.set(id, { ...row, counted: row.counted + 1 });
  }
  return [...rows.values()];
}
