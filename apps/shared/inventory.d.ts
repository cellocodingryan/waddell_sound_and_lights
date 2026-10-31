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
export function findInventoryStockConflicts(
  requirements: { inventory_item_id: string; quantity: number }[],
  inventory: InventoryRecord[],
): InventoryStockConflict[];
export function getContainerStockUsage(inventory: InventoryRecord[]): Map<string, number>;
export function findContainerStockConflict(inventory: (InventoryRecord & { total_quantity: number })[]): ContainerStockConflict | null;
export function resolveShowInventory(
  lines: { equipment_id?: string | null; package_id?: string | null; quantity: number }[],
  inventory: InventoryRecord[],
  packages: { id: string; items?: InventoryRelation[] }[],
): PackingItem[];
