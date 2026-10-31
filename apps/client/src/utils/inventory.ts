export type InventoryRelation = { inventory_item_id: string; quantity: number };
export type InventoryRecord = {
  id: string;
  name: string;
  total_quantity?: number;
  is_container?: boolean;
  is_rentable?: boolean;
  linked_items?: InventoryRelation[];
  contents?: InventoryRelation[];
};
export type PackingItem = {
  inventory_item_id: string;
  name: string;
  quantity: number;
  automatic_quantity: number;
  is_container: boolean;
  is_rentable: boolean;
  container_ids: string[];
};
export type ContainerStockConflict = {
  inventory_item_id: string;
  name: string;
  total_quantity: number;
  allocated_quantity: number;
};
export type InventoryStockConflict = {
  inventory_item_id: string;
  name: string;
  total_quantity: number;
  requested_quantity: number;
};
type ShowInventoryLine = { equipment_id?: string | null; package_id?: string | null; quantity: number };
type InventoryPackage = { id: string; items?: InventoryRelation[] };

// Count physical assignments once, separately from automatic show dependencies.
export function getContainerStockUsage(inventory: InventoryRecord[]): Map<string, number> {
  const assigned = new Map<string, number>();
  for (const container of inventory) {
    if (!container.is_container) continue;
    for (const content of container.contents ?? []) {
      const id = content.inventory_item_id;
      assigned.set(id, (assigned.get(id) ?? 0) + content.quantity * (container.total_quantity ?? 0));
    }
  }
  return assigned;
}

export function findContainerStockConflict(inventory: (InventoryRecord & { total_quantity: number })[]): ContainerStockConflict | null {
  const assigned = getContainerStockUsage(inventory);
  const item = inventory.find((entry) => (assigned.get(entry.id) ?? 0) > entry.total_quantity);
  return item ? {
    inventory_item_id: item.id,
    name: item.name,
    total_quantity: item.total_quantity,
    allocated_quantity: assigned.get(item.id) ?? 0,
  } : null;
}

export function findInventoryStockConflicts(requirements: InventoryRelation[], inventory: InventoryRecord[]): InventoryStockConflict[] {
  const quantities = new Map<string, number>();
  for (const item of requirements) {
    quantities.set(item.inventory_item_id, (quantities.get(item.inventory_item_id) ?? 0) + item.quantity);
  }
  return inventory.flatMap((item) => {
    const requested = quantities.get(item.id) ?? 0;
    const owned = item.total_quantity ?? 0;
    return requested > owned ? [{
      inventory_item_id: item.id,
      name: item.name,
      total_quantity: owned,
      requested_quantity: requested,
    }] : [];
  });
}

// Expand equipment for packing-list and availability previews in the show editor.
export function resolveShowInventory(lines: ShowInventoryLine[], inventory: InventoryRecord[], packages: InventoryPackage[]): PackingItem[] {
  const items = new Map(inventory.map((item) => [item.id, item]));
  const packageById = new Map(packages.map((item) => [item.id, item]));
  const quantities = new Map<string, number>();
  const directQuantities = new Map<string, number>();
  const order: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const edges = (item: InventoryRecord) => [...(item.linked_items ?? []), ...(item.contents ?? [])];
  const add = (map: Map<string, number>, id: string, quantity: number) => {
    const total = (map.get(id) ?? 0) + quantity;
    if (!Number.isSafeInteger(total) || total > 2147483647) throw new Error("invalid_quantity");
    map.set(id, total);
  };
  function visit(id: string) {
    if (visiting.has(id)) throw new Error("inventory_link_cycle");
    if (visited.has(id)) return;
    const item = items.get(id);
    if (!item) throw new Error("invalid_inventory_item_id");
    visiting.add(id);
    for (const edge of edges(item)) visit(edge.inventory_item_id);
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  }
  function root(id: string, quantity: number) {
    visit(id);
    add(quantities, id, quantity);
    add(directQuantities, id, quantity);
  }
  for (const line of lines) {
    if (line.package_id) {
      const pkg = packageById.get(line.package_id);
      if (!pkg) throw new Error("invalid_package_id");
      for (const part of pkg.items ?? []) root(part.inventory_item_id, part.quantity * line.quantity);
    } else if (line.equipment_id) {
      root(line.equipment_id, line.quantity);
    }
  }
  // Expand parents before children after aggregating all incoming quantities.
  for (const id of order.reverse()) {
    for (const edge of edges(items.get(id)!)) {
      add(quantities, edge.inventory_item_id, quantities.get(id)! * edge.quantity);
    }
  }
  return [...quantities].map(([id, quantity]) => {
    const item = items.get(id)!;
    return {
      inventory_item_id: id,
      name: item.name,
      quantity,
      automatic_quantity: quantity - (directQuantities.get(id) ?? 0),
      is_container: item.is_container === true,
      is_rentable: item.is_rentable !== false && !item.is_container,
      container_ids: inventory.filter((container) => quantities.has(container.id)
        && (container.contents ?? []).some((content) => content.inventory_item_id === id))
        .map((container) => container.id),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
