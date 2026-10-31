import type { ReactNode } from "react";
import { getContainerStockUsage } from "../../../shared/inventory.js";

export type InventoryRelationForm = { inventory_item_id: string; quantity: string };

type Props = {
  title: string;
  description: string;
  itemId: string | null;
  inventory: { id: string | null; name: string; is_container: boolean; total_quantity: string; contents: InventoryRelationForm[] }[];
  containerQuantity?: number;
  value: InventoryRelationForm[];
  onChange: (value: InventoryRelationForm[]) => void;
  onScanBarcodes?: () => void;
  scanner?: ReactNode;
};

const fieldClass = "h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45";

export default function InventoryRelationsEditor({ title, description, itemId, inventory, containerQuantity, value, onChange, onScanBarcodes, scanner }: Props) {
  const options = inventory.filter((item) => item.id && item.id !== itemId);
  const isContents = containerQuantity !== undefined;
  const assignedElsewhere = getContainerStockUsage(inventory
    .filter((item) => item.id && item.id !== itemId)
    .map((item) => ({
      id: item.id!, name: item.name, is_container: item.is_container, total_quantity: Number(item.total_quantity) || 0,
      contents: item.contents.map((content) => ({ ...content, quantity: Number(content.quantity) || 0 })),
    })));
  const available = (id: string) => Math.max(0, Number(inventory.find((item) => item.id === id)?.total_quantity ?? 0) - (assignedElsewhere.get(id) ?? 0));
  return (
    <section aria-label={title} className="space-y-5 rounded-xl border border-white/15 bg-black/20 p-4 sm:p-5">
      <div className="space-y-3">
        <div className="flex min-h-10 items-center justify-between gap-4">
          <h3 className="min-w-0 text-sm font-medium leading-5 text-white">{title}</h3>
          <button type="button" disabled={options.length === 0} onClick={() => onChange([...value, { inventory_item_id: "", quantity: "1" }])}
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-white/15 px-3 text-sm text-white/75 disabled:opacity-50">
            Add {title === "Container contents" ? "content" : "link"}
          </button>
        </div>
        <p className="text-xs leading-5 text-white/55">{description}</p>
        {onScanBarcodes && <button type="button" onClick={onScanBarcodes}
          className="inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/75">
          Scan items inside
        </button>}
      </div>
      {scanner}
      {value.map((relation, index) => {
        const selected = inventory.find((item) => item.id === relation.inventory_item_id);
        const limit = isContents && containerQuantity > 0 ? Math.floor(available(relation.inventory_item_id) / containerQuantity) : undefined;
        const exceedsStock = limit !== undefined && Number(relation.quantity) > limit;
        return (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-4 border-t border-white/10 pt-5">
            <label className="col-span-2 grid min-w-0 gap-2 text-sm leading-5 text-white/75">
              {title === "Container contents" ? "Contained item" : "Linked item or container"}
              <select className={fieldClass} value={relation.inventory_item_id}
                onChange={(event) => onChange(value.map((entry, i) => i === index ? { ...entry, inventory_item_id: event.target.value } : entry))}>
                <option value="">Choose an item</option>
                {options.filter((item) => !value.some((entry, i) => i !== index && entry.inventory_item_id === item.id)).map((item) => (
                  <option key={item.id} value={item.id!} disabled={isContents && available(item.id!) === 0 && item.id !== relation.inventory_item_id}>
                    {item.name || "Unnamed item"}{item.is_container ? " (container)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-2 text-sm leading-5 text-white/75">
              Quantity
              <input className={fieldClass} type="number" min="1" max={limit} step="1" value={relation.quantity} aria-invalid={exceedsStock || undefined}
                onChange={(event) => onChange(value.map((entry, i) => i === index ? { ...entry, quantity: event.target.value } : entry))} />
            </label>
            <button type="button" className="inline-flex h-10 items-center justify-center self-end rounded-xl border border-white/15 px-4 text-sm text-white/75"
              onClick={() => onChange(value.filter((_, i) => i !== index))}>Remove</button>
            {isContents && selected && <p className="col-span-2 text-xs leading-5 text-white/55">
              {available(selected.id!)} available of {selected.total_quantity} owned; {assignedElsewhere.get(selected.id!) ?? 0} in other containers.
            </p>}
            {exceedsStock && <p role="alert" className="col-span-2 text-xs leading-5 text-red-200">Exceeds available stock. Maximum {limit} per container.</p>}
          </div>
        );
      })}
      {options.length === 0 && <p className="text-xs leading-5 text-white/55">Save another inventory item before adding it here.</p>}
    </section>
  );
}
