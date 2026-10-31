import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

const speakerId = "11111111-1111-4111-8111-111111111111";
const cableId = "22222222-2222-4222-8222-222222222222";
const caseId = "33333333-3333-4333-8333-333333333333";
const nestedId = "44444444-4444-4444-8444-444444444444";
const base = { cost_cents: 10000, default_rental_price_cents: 5000, is_rentable: true, is_container: false, linked_items: [], contents: [] };
const fixtures = () => [
  { ...base, id: speakerId, name: "Speaker", total_quantity: 2, barcodes: ["10001", "10002", "10003"], linked_items: [{ inventory_item_id: cableId, quantity: 1 }] },
  { ...base, id: cableId, name: "XLR", total_quantity: 2, barcodes: ["20001", "20002"], is_rentable: false },
  { ...base, id: caseId, name: "Cable case", total_quantity: 4, barcodes: ["30000"], is_container: true, is_rentable: false,
    contents: [{ inventory_item_id: speakerId, quantity: 1 }, { inventory_item_id: cableId, quantity: 2 }] },
];

async function setup(page: Page, records = fixtures()) {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const writes: string[] = [];
  await page.route("**/api/inventory-items**", (route) => {
    if (route.request().method() !== "GET") writes.push(route.request().method());
    return route.fulfill({ json: { inventory_items: records } });
  });
  await page.reload();
  return writes;
}

async function scan(dialog: Locator, barcode: string) {
  const input = dialog.getByLabel("Barcode number", { exact: true });
  await input.fill(barcode);
  await input.press("Enter");
  await expect(input).toHaveValue("");
}

test("inventory verification counts unique units by type and shows missing and extra units without writing inventory", async ({ page }) => {
  const writes = await setup(page);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByRole("button", { name: "Verify inventory", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Verify inventory", exact: true });
  await expect(dialog.getByLabel("Barcode number", { exact: true })).toBeFocused();
  await expect(dialog.getByRole("status")).toContainText("0 scanned / 4 expected");
  await expect(dialog.getByRole("status")).toContainText("4 missing · 0 extra");
  await expect(dialog.getByRole("rowheader", { name: "Cable case", exact: true })).toHaveCount(0);
  for (const barcode of ["10001", "10001", "10002", "20001", "20002"]) await scan(dialog, barcode);
  await expect(dialog.getByRole("status")).toContainText("4 scanned / 4 expected");
  await expect(dialog.getByRole("status")).toContainText("All counts match");
  await expect(dialog.getByRole("row", { name: "Speaker 2 2 Verified", exact: true })).toBeVisible();
  await expect(dialog.getByRole("row", { name: "XLR 2 2 Verified", exact: true })).toBeVisible();

  await scan(dialog, "10003");
  await expect(dialog.getByRole("row", { name: "Speaker 2 3 Extra 1", exact: true })).toBeVisible();
  await scan(dialog, "99999");
  await expect(dialog.getByRole("row", { name: "Unknown barcode 99999 0 1 Extra 1", exact: true })).toBeVisible();
  await expect(dialog.getByRole("status")).toContainText("0 missing · 2 extra");
  await dialog.getByText("Scanned barcodes (6)", { exact: true }).click();
  await dialog.getByRole("button", { name: "Remove scan 99999", exact: true }).click();
  await dialog.getByRole("button", { name: "Remove scan 10003", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("All counts match");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Verify inventory", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Verify inventory", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("0 scanned / 4 expected");
  expect(writes).toEqual([]);
});

test("a single inventory type can be verified and restarted, with Escape closing the modal", async ({ page }) => {
  await setup(page);
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  const verify = page.getByRole("button", { name: "Verify Speaker", exact: true });
  await verify.click();
  const dialog = page.getByRole("dialog", { name: "Verify inventory: Speaker", exact: true });
  await expect(dialog.getByRole("status")).toContainText("0 scanned / 2 expected");
  await expect(dialog.getByRole("rowheader", { name: "XLR", exact: true })).toHaveCount(0);
  await scan(dialog, "10001");
  await scan(dialog, "20001");
  await expect(dialog.getByRole("status")).toContainText("1 missing · 1 extra");
  await dialog.getByRole("button", { name: "Start over", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("0 scanned / 2 expected");
  await expect(dialog.getByLabel("Barcode number", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(verify).toBeFocused();
});

test("container verification counts the contents of one container and flags unexpected gear", async ({ page }) => {
  const writes = await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByRole("button", { name: "Verify contents of Cable case", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Verify contents: Cable case", exact: true });
  await expect(dialog.getByRole("status")).toContainText("0 scanned / 3 expected");
  for (const barcode of ["10001", "10001", "20001", "20002"]) await scan(dialog, barcode);
  await expect(dialog.getByRole("status")).toContainText("All counts match");
  await scan(dialog, "30000");
  await expect(dialog.getByRole("row", { name: "Cable case 0 1 Extra 1", exact: true })).toBeVisible();
  await expect(dialog.getByRole("status")).toContainText("0 missing · 1 extra");
  await dialog.screenshot({ path: "/tmp/inventory-verification-mobile.png" });
  await dialog.getByRole("button", { name: "Close verification", exact: true }).click();
  expect(writes).toEqual([]);
});

test("nested containers contribute physical contents without including automatic linked gear", async ({ page }) => {
  const records = fixtures();
  records[2].contents = [{ inventory_item_id: speakerId, quantity: 1 }, { inventory_item_id: nestedId, quantity: 1 }];
  records.push({ ...base, id: nestedId, name: "Small case", total_quantity: 1, barcodes: ["40000"], is_container: true, is_rentable: false,
    contents: [{ inventory_item_id: cableId, quantity: 2 }] });
  await setup(page, records);
  await page.getByRole("button", { name: "Containers", exact: true }).click();
  await page.getByRole("button", { name: "Verify contents of Cable case", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Verify contents: Cable case", exact: true });
  await expect(dialog.getByRole("status")).toContainText("0 scanned / 4 expected");
  for (const barcode of ["10001", "20001", "20002", "40000"]) await scan(dialog, barcode);
  await expect(dialog.getByRole("status")).toContainText("All counts match");
});

test("verification camera requests permission, keeps counting, and stops on modal close", async ({ page }) => {
  await setup(page);
  await page.route("**/@zxing_browser.js*", (route) => route.fulfill({ contentType: "text/javascript", body: `
    export const BarcodeFormat = { CODE_128: 4 };
    export class BrowserMultiFormatReader {
      async decodeFromVideoElement(video, callback) {
        window.emitVerificationBarcode = (barcode) => callback({ getText: () => barcode });
        return { stop() { window.emitVerificationBarcode = null; } };
      }
    }
  ` }));
  await page.addInitScript(() => {
    const state = window as unknown as {
      cameraRequests: number; stoppedStreams: number[];
      answerPermission: ((allow: boolean) => void)[];
    };
    state.cameraRequests = 0;
    state.stoppedStreams = [];
    state.answerPermission = [];
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: () => {
      const request = state.cameraRequests++;
      return new Promise<MediaStream>((resolve, reject) => {
        state.answerPermission.push((allow) => {
          const stream = new MediaStream();
          Object.defineProperty(stream, "getTracks", { value: () => [{ stop() { state.stoppedStreams.push(request); } }] });
          if (allow) resolve(stream);
          else reject(new DOMException("Permission denied", "NotAllowedError"));
        });
      });
    } } });
    HTMLVideoElement.prototype.play = async () => {};
  });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByRole("button", { name: "Verify Speaker", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Verify inventory: Speaker", exact: true });
  await dialog.getByRole("button", { name: "Scan barcode", exact: true }).click();
  await expect(dialog.getByText(/Requesting camera access/)).toBeVisible();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();

  // A response to the closed modal's prompt must not start a camera in the new session.
  await page.getByRole("button", { name: "Verify Speaker", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan barcode", exact: true }).click();
  await page.evaluate(() => (window as unknown as { answerPermission: ((allow: boolean) => void)[] }).answerPermission[0](true));
  await expect.poll(() => page.evaluate(() => (window as unknown as { stoppedStreams: number[] }).stoppedStreams)).toEqual([0]);
  await expect(dialog.getByText(/Requesting camera access/)).toBeVisible();
  await page.evaluate(() => (window as unknown as { answerPermission: ((allow: boolean) => void)[] }).answerPermission[1](true));
  await page.waitForFunction(() => typeof (window as unknown as { emitVerificationBarcode: unknown }).emitVerificationBarcode === "function");
  for (const barcode of ["10001", "10001", "10002"]) {
    await page.evaluate((value) => (window as unknown as { emitVerificationBarcode: (value: string) => void }).emitVerificationBarcode(value), barcode);
    await expect(dialog.getByRole("button", { name: "Stop scan", exact: true })).toBeVisible();
  }
  await expect(dialog.getByRole("status")).toContainText("2 scanned / 2 expected");
  await expect(dialog.getByRole("status")).toContainText("All counts match");
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => (window as unknown as { stoppedStreams: number[] }).stoppedStreams)).toEqual([0, 1]);
  expect(await page.evaluate(() => (window as unknown as { emitVerificationBarcode: unknown }).emitVerificationBarcode)).toBeNull();
});
