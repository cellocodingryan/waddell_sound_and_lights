import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

const speakerId = "11111111-1111-4111-8111-111111111111";
const cableId = "22222222-2222-4222-8222-222222222222";
const caseId = "33333333-3333-4333-8333-333333333333";
const base = { total_quantity: 20, cost_cents: 10000, default_rental_price_cents: 5000, barcodes: [], is_rentable: true, is_container: false, linked_items: [], contents: [] };
const fixtures = () => [
  { ...base, id: speakerId, name: "Speaker", linked_items: [{ inventory_item_id: caseId, quantity: 1 }] },
  { ...base, id: cableId, name: "XLR", is_rentable: false, default_rental_price_cents: 0 },
  { ...base, id: caseId, name: "Cable case", total_quantity: 1, is_container: true, is_rentable: false, default_rental_price_cents: 0, contents: [{ inventory_item_id: cableId, quantity: 2 }] },
];

test("inventory saves rentability and container contents", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const records = fixtures();
  const saved: Record<string, unknown>[] = [];
  await page.route("**/api/inventory-items**", async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: records } });
    const payload = route.request().postDataJSON();
    saved.push(payload);
    return route.fulfill({ json: { inventory_item: { id: route.request().method() === "POST" ? "44444444-4444-4444-8444-444444444444" : speakerId, ...payload } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(page.getByText("Cable case", { exact: true })).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Add container", exact: true })).not.toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  await page.getByRole("switch", { name: "Rentable" }).uncheck();
  await expect(page.getByLabel("Rental price", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ is_rentable: false, is_container: false, default_rental_price_cents: 0 });
  expect(saved[0].linked_items).toEqual([{ inventory_item_id: caseId, quantity: 1 }]);

  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Containers", exact: true })).toBeVisible();
  await expect(page.getByText("Cable case", { exact: true })).toBeVisible();
  await expect(page.getByText("Speaker", { exact: true })).not.toBeVisible();
  await page.getByRole("button", { name: "Add container", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Road case");
  await page.getByLabel("Quantity", { exact: true }).fill("1");
  await expect(page.getByRole("switch", { name: "Rentable" })).toBeDisabled();
  await expect(page.getByRole("switch", { name: "Rentable" })).not.toBeChecked();
  await page.getByRole("button", { name: "Add content", exact: true }).click();
  const contents = page.getByRole("region", { name: "Container contents" });
  await contents.getByRole("combobox", { name: "Contained item", exact: true }).selectOption(cableId);
  await contents.getByLabel("Quantity", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toMatchObject({ name: "Road case", is_container: true, is_rentable: false, contents: [{ inventory_item_id: cableId, quantity: 4 }] });
});

test("packages offer only rentable inventory", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.route("**/api/inventory-items", (route) => route.fulfill({ json: { inventory_items: fixtures() } }));
  await page.reload();
  await page.getByRole("button", { name: "Packages", exact: true }).click();
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  const options = page.getByRole("combobox", { name: "Item", exact: true }).locator("option");
  await expect(options).toHaveText(["Choose an item", "Speaker"]);
});

test("package quantities are limited to owned inventory and reset availability for each package", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const records = [{ ...fixtures()[0], total_quantity: 2, linked_items: [] }];
  const saved: Record<string, unknown>[] = [];
  await page.route("**/api/inventory-items", (route) => route.fulfill({ json: { inventory_items: records } }));
  await page.route("**/api/packages", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { packages: [] } });
    const payload = route.request().postDataJSON();
    saved.push(payload);
    return route.fulfill({ json: { package: { ...payload, id: `pkg_${saved.length}`, default_rental_price_cents: 10000 } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Packages", exact: true }).click();
  for (const name of ["PA", "DJ"]) {
    await page.getByRole("button", { name: "Add package", exact: true }).click();
    await page.getByLabel("Package name", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Add item", exact: true }).click();
    const quantity = page.getByLabel("Quantity", { exact: true });
    await expect(quantity).toHaveAttribute("max", "2");
    await quantity.fill("3");
    await expect(quantity).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toContainText("Speaker: 3 required, but only 2 owned.");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await quantity.fill("2");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Package saved.", { exact: true })).toBeVisible();
  }
  expect(saved).toHaveLength(2);
  for (const payload of saved) expect(payload.items).toEqual([{ inventory_item_id: speakerId, quantity: 2 }]);
});

test("package Add item explains inventory load failures and works after retry", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  let failed = true;
  await page.route("**/api/inventory-items", (route) => route.fulfill(failed
    ? { status: 500, json: { error: "server_error" } }
    : { json: { inventory_items: fixtures() } }));
  await page.reload();
  await page.getByRole("button", { name: "Packages", exact: true }).click();
  await page.getByRole("button", { name: "Add package", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Unable to load inventory.");
  await expect(page.getByRole("button", { name: "Add item", exact: true })).toBeDisabled();
  failed = false;
  await page.getByRole("button", { name: "Retry inventory", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add item", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Add item", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Item", exact: true })).toHaveValue(speakerId);
});

test("container barcodes only select containers and create new containers", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const saved: { id: string; payload: Record<string, unknown> }[] = [];
  await page.route("**/api/inventory-items**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: fixtures() } });
    const id = route.request().method() === "POST"
      ? "44444444-4444-4444-8444-444444444444"
      : route.request().url().split("/").pop()!;
    const payload = route.request().postDataJSON();
    saved.push({ id, payload });
    return route.fulfill({ json: { inventory_item: { id, ...payload } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByLabel("Barcode number", { exact: true }).fill("10001");
  await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  const existing = page.getByRole("combobox", { name: "This is another of" });
  await expect(existing.locator("option")).toHaveText(["Select existing item", "Speaker", "XLR"]);
  await existing.selectOption("0");
  await page.getByRole("button", { name: "Add to existing", exact: true }).click();
  await expect.poll(() => saved.length).toBe(1);

  // The previous item must not become the default target in Containers.
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByLabel("Barcode number", { exact: true }).fill("20001");
  await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  const container = page.getByRole("combobox", { name: "Assign to container", exact: true });
  await expect(container.locator("option")).toHaveText(["Select existing container", "Cable case"]);
  await expect(container).toHaveValue("");
  await expect(page.getByRole("button", { name: "Set container barcode", exact: true })).toBeDisabled();
  await container.selectOption("2");
  await page.getByRole("button", { name: "Set container barcode", exact: true }).click();
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toMatchObject({ id: caseId, payload: { is_container: true, is_rentable: false, total_quantity: 1, barcodes: ["20001"] } });

  await page.getByLabel("Barcode number", { exact: true }).fill("20002");
  await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  await page.getByRole("button", { name: "New container", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("New road case");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saved.length).toBe(3);
  expect(saved[2].payload).toMatchObject({ name: "New road case", is_container: true, is_rentable: false, barcodes: ["20002"] });
});

test("container scans do not preselect an item that owns the barcode", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const records = fixtures().map((item) => ({ ...item, barcodes: item.id === speakerId ? ["10001"] : [] }));
  await page.route("**/api/inventory-items", (route) => route.fulfill({ json: { inventory_items: records } }));
  await page.reload();
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByLabel("Barcode number", { exact: true }).fill("10001");
  await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  const existing = page.getByRole("combobox", { name: "Assign to container", exact: true });
  await expect(existing).toHaveValue("");
  await expect(existing.locator("option")).toHaveText(["Select existing container", "Cable case"]);
  await expect(page.getByRole("button", { name: "Override assignment", exact: true })).not.toBeVisible();
  await existing.selectOption("2");
  await expect(page.getByRole("button", { name: "Override assignment", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(existing).not.toBeVisible();
  await page.getByLabel("Barcode number", { exact: true }).fill("10001");
  await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "This is another of" })).toHaveValue("0");
  await expect(page.getByRole("button", { name: "Already assigned", exact: true })).toBeDisabled();
});

for (const target of [
  { tab: "Inventory", id: speakerId, name: "Speaker", quantity: 20, isContainer: false },
]) {
  test(`focused scanning batches barcodes for an existing ${target.isContainer ? "container" : "item"}`, async ({ page }) => {
    await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
    const records = fixtures().map((item) => ({ ...item, barcodes: item.id === cableId ? ["99999"] : [] }));
    const saved: { id: string; payload: Record<string, unknown> }[] = [];
    await page.route("**/api/inventory-items**", (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: records } });
      const id = route.request().url().split("/").pop()!;
      const payload = route.request().postDataJSON();
      saved.push({ id, payload });
      return route.fulfill({ json: { inventory_item: { id, ...payload } } });
    });
    await page.reload();
    await page.getByRole("button", { name: target.tab, exact: true }).click();
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    await page.getByRole("button", { name: `Scan barcodes for ${target.name}`, exact: true }).click();
    const focus = page.getByRole("region", { name: "Focused barcode scanning" });
    await expect(focus).toContainText(`Scanning barcodes for ${target.name}`);
    const input = page.getByLabel("Barcode number", { exact: true });
    await expect(input).toBeFocused();
    await expect(page.getByRole("region", { name: `${target.isContainer ? "Container" : "Inventory item"}: ${target.name}`, exact: true })
      .getByRole("region", { name: "Focused barcode scanning" })).toBeVisible();
    await expect(focus.getByLabel("Barcode number", { exact: true })).toBeFocused();
    for (const barcode of ["10001", "10001", "99999", "10002"]) {
      await input.fill(barcode);
      await input.press("Enter");
      await expect(input).toHaveValue("");
    }
    await expect(focus).toContainText(`2 barcodes associated · Quantity ${target.quantity + 2}`);
    await expect(page.getByRole("combobox", { name: "This is another of" })).not.toBeVisible();
    expect(saved).toHaveLength(0);
    await page.getByRole("button", { name: "Finish scanning", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => saved.length).toBe(1);
    expect(saved[0]).toMatchObject({ id: target.id, payload: {
      is_container: target.isContainer, total_quantity: target.quantity + 2, barcodes: ["10001", "10002"],
    } });
    await expect(page.getByRole("heading", { name: target.tab, exact: true })).toBeVisible();
  });
}

test("contents scanning adds registered items only to the selected container", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const selectedId = "44444444-4444-4444-8444-444444444444";
  const records = [
    ...fixtures().map((item) => ({ ...item, barcodes: item.id === caseId ? ["30000"] : item.id === speakerId ? ["20001", "20002"] : ["20003"] })),
    { ...base, id: selectedId, name: "Selected road case", total_quantity: 1, is_container: true, is_rentable: false, barcodes: ["40000"] },
  ];
  const saved: { id: string; payload: Record<string, unknown> }[] = [];
  await page.route("**/api/inventory-items**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: records } });
    const id = route.request().url().split("/").pop()!;
    const payload = route.request().postDataJSON();
    saved.push({ id, payload });
    return route.fulfill({ json: { inventory_item: { id, ...payload } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  const selected = page.getByRole("region", { name: "Container: Selected road case", exact: true });
  const other = page.getByRole("region", { name: "Container: Cable case", exact: true });
  await selected.getByRole("button", { name: "Edit", exact: true }).click();
  await selected.getByRole("button", { name: "Scan items inside", exact: true }).click();
  const scanner = selected.getByRole("region", { name: "Focused barcode scanning" });
  const input = scanner.getByLabel("Barcode number", { exact: true });
  await expect(input).toBeFocused();
  for (const barcode of ["20001", "20001", "20002", "30000", "40000", "99999", "20003"]) {
    await input.fill(barcode);
    await scanner.getByRole("button", { name: "Use barcode", exact: true }).click();
    await expect(input).toBeFocused();
    await expect(selected.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    await expect(other.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  }
  await expect(scanner).toContainText("3 items inside per container");
  const contents = selected.getByRole("region", { name: "Container contents", exact: true });
  await expect(contents.getByRole("combobox", { name: "Contained item", exact: true })).toHaveCount(2);
  await expect(contents.getByLabel("Quantity", { exact: true }).nth(0)).toHaveValue("2");
  await expect(contents.getByLabel("Quantity", { exact: true }).nth(1)).toHaveValue("1");
  await expect(scanner.getByRole("button", { name: "Scan barcode", exact: true })).toBeVisible();
  await selected.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ id: selectedId, payload: {
    is_container: true, barcodes: ["40000"], total_quantity: 1,
    contents: [{ inventory_item_id: speakerId, quantity: 2 }, { inventory_item_id: cableId, quantity: 1 }],
  } });
  await other.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(other.getByText("30000", { exact: true })).toBeVisible();
});

test("new container has one replaceable barcode and a separate contents scan mode", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const saved: Record<string, unknown>[] = [];
  await page.route("**/api/inventory-items**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: fixtures().map((item) => ({
      ...item, barcodes: item.id === speakerId ? ["10001", "10002"] : [],
    })) } });
    const payload = route.request().postDataJSON();
    saved.push(payload);
    return route.fulfill({ json: { inventory_item: { id: "44444444-4444-4444-8444-444444444444", ...payload } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByRole("button", { name: "Add container", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Road case");
  await page.getByRole("button", { name: "Set container barcode for Road case", exact: true }).click();
  for (const barcode of ["20001", "20002"]) {
    await page.getByLabel("Barcode number", { exact: true }).fill(barcode);
    await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  }
  await expect(page.getByRole("region", { name: "Container barcode", exact: true }).getByText("20001", { exact: true })).not.toBeVisible();
  await expect(page.getByRole("region", { name: "Container barcode", exact: true }).getByText("20002", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Scan items inside", exact: true }).click();
  for (const barcode of ["10001", "10002"]) {
    await page.getByLabel("Barcode number", { exact: true }).fill(barcode);
    await page.getByRole("button", { name: "Use barcode", exact: true }).click();
  }
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ name: "Road case", is_container: true, is_rentable: false, total_quantity: 1, barcodes: ["20002"],
    contents: [{ inventory_item_id: speakerId, quantity: 2 }],
  });
  await expect(page.getByRole("region", { name: "Focused barcode scanning" })).not.toBeVisible();
});

test("focused camera scanning continues across barcodes and stops when switching tabs", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.route("**/api/inventory-items", (route) => route.fulfill({ json: { inventory_items: fixtures().map((item) => ({
    ...item, barcodes: item.id === cableId ? ["20001", "20002"] : [],
  })) } }));
  await page.route("**/@zxing_browser.js*", (route) => route.fulfill({ contentType: "text/javascript", body: `
    export const BarcodeFormat = { CODE_128: 4 };
    export class BrowserMultiFormatReader {
      async decodeFromVideoElement(video, callback) {
        window.emitTestBarcode = (code) => callback({ getText: () => code });
        return { stop() { window.emitTestBarcode = null; } };
      }
    }
  ` }));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => new MediaStream() } });
    HTMLVideoElement.prototype.play = async () => {};
  });
  await page.reload();
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Scan items inside", exact: true }).click();
  await page.getByRole("button", { name: "Scan barcode", exact: true }).click();
  await page.waitForFunction(() => typeof (window as unknown as { emitTestBarcode: unknown }).emitTestBarcode === "function");
  for (const barcode of ["20001", "20001", "20002"]) {
    await page.evaluate((code) => (window as unknown as { emitTestBarcode: (code: string) => void }).emitTestBarcode(code), barcode);
    await expect(page.getByRole("button", { name: "Stop scan", exact: true })).toBeVisible();
  }
  await expect(page.getByRole("region", { name: "Focused barcode scanning" })).toContainText("4 items inside per container");
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await expect(page.getByRole("region", { name: "Focused barcode scanning" })).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { emitTestBarcode: unknown }).emitTestBarcode)).toBeNull();
});

test("contents scanning rejects stock shortages and items linking back to the container", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const records = fixtures().map((item) => ({
    ...item, total_quantity: item.id === cableId ? 3 : item.total_quantity,
    barcodes: item.id === cableId ? ["10001", "10002"] : item.id === speakerId ? ["10003"] : ["40000"],
  }));
  const saved: Record<string, unknown>[] = [];
  await page.route("**/api/inventory-items**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: records } });
    const payload = route.request().postDataJSON();
    saved.push(payload);
    return route.fulfill({ json: { inventory_item: { id: caseId, ...payload } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Scan items inside", exact: true }).click();
  const input = page.getByLabel("Barcode number", { exact: true });
  await input.fill("10001");
  await input.press("Enter");
  await expect(page.getByRole("region", { name: "Focused barcode scanning" })).toContainText("3 items inside per container");
  await input.fill("10002");
  await input.press("Enter");
  await expect(page.getByText("XLR: 4 assigned across containers, but only 3 owned. Reduce container contents or increase the owned quantity.", { exact: true })).toBeVisible();
  await input.fill("10003");
  await input.press("Enter");
  await expect(page.getByText("This item links back to the container and cannot be added to its contents.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => saved.length).toBe(1);
  expect(saved[0]).toMatchObject({ barcodes: ["40000"], total_quantity: 1, contents: [{ inventory_item_id: cableId, quantity: 3 }] });
});

test("container editor shows stock assigned elsewhere and reports an over-allocation", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const records = fixtures();
  records[1].total_quantity = 2;
  records[2].contents = [{ inventory_item_id: cableId, quantity: 1 }];
  await page.route("**/api/inventory-items**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { inventory_items: records } });
    const payload = route.request().postDataJSON();
    if (payload.contents[0].quantity > 1) return route.fulfill({ status: 409, json: {
      error: "container_quantity_exceeds_stock",
      stock_conflict: { inventory_item_id: cableId, name: "XLR", total_quantity: 2, allocated_quantity: 3 },
    } });
    return route.fulfill({ json: { inventory_item: { id: "44444444-4444-4444-8444-444444444444", ...payload } } });
  });
  await page.reload();
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).last().click();
  const contents = page.getByRole("region", { name: "Container contents" });
  await expect(contents.getByLabel("Quantity", { exact: true })).toHaveAttribute("max", "2");
  await page.getByRole("button", { name: "Add container", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill("Second case");
  await page.getByLabel("Quantity", { exact: true }).fill("1");
  await contents.getByRole("button", { name: "Add content" }).click();
  await contents.getByRole("combobox", { name: "Contained item", exact: true }).selectOption(cableId);
  await expect(contents.getByText("1 available of 2 owned; 1 in other containers.")).toBeVisible();
  const quantity = contents.getByLabel("Quantity", { exact: true });
  await expect(quantity).toHaveAttribute("max", "1");
  await quantity.fill("2");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await expect(contents.getByRole("alert")).toContainText("Maximum 1 per container");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("XLR: 3 assigned across containers, but only 2 owned.", { exact: false })).toBeVisible();
  await quantity.fill("1");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Inventory item saved.", { exact: true })).toBeVisible();
});

test("show packing list expands packages and linked containers as quantities change", async ({ page }) => {
  await expectPageToRender(page, { path: "/shows/show_test", expectedText: "Test Show" });
  await page.route("**/api/shows/show_test", (route) => route.fulfill({ json: { show: {
    id: "show_test", title: "Test Show", status: "QUOTE", parameters: [], schedule_items: [], labor_entries: [],
    inventory_items: fixtures(),
    packages: [{ id: "pa", package_name: "PA", default_rental_price_cents: 10000, items: [{ inventory_item_id: speakerId, quantity: 2 }] }],
    show_equipment_items: [{ id: "line", package_id: "pa", equipment_id: null, quantity: 2, price_cents: null }],
  } } }));
  await page.reload();
  await page.getByRole("button", { name: /Equipment & Packages/ }).click();
  const packingList = page.getByRole("region", { name: "Show packing list" });
  await expect(packingList.getByRole("row", { name: /^Speaker / })).toContainText("4");
  await expect(packingList.getByRole("row", { name: /^XLR / })).toContainText("8");
  await expect(packingList.getByRole("row", { name: /^Cable case / })).toContainText("4 automatically included");
  await page.getByLabel("Quantity", { exact: true }).fill("3");
  await expect(packingList.getByRole("row", { name: /^Speaker / })).toContainText("6");
  await expect(packingList.getByRole("row", { name: /^XLR / })).toContainText("12");
  await page.getByRole("button", { name: "Remove equipment line" }).click();
  await expect(packingList.getByText("Add equipment or a package to build the packing list.")).toBeVisible();
});
