import { expect, test } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

for (const permission of ["allow", "deny"] as const) {
  test(`barcode scanner waits for camera permission: ${permission}`, async ({ page }) => {
    await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
    await page.route("**/@zxing_browser.js*", (route) => route.fulfill({
      contentType: "text/javascript",
      body: `
        export const BarcodeFormat = { CODE_128: 4 };
        export class BrowserMultiFormatReader {
          async decodeFromVideoElement() {
            window.cameraDecoderStarted = true;
            return { stop() {} };
          }
        }
      `,
    }));
    await page.addInitScript(() => {
      const state = window as unknown as {
        cameraRequests: number;
        cameraDecoderStarted: boolean;
        answerCameraPermission: (allow: boolean) => void;
      };
      state.cameraRequests = 0;
      state.cameraDecoderStarted = false;
      Object.defineProperty(navigator, "mediaDevices", { value: {
        getUserMedia: () => {
          state.cameraRequests += 1;
          return new Promise<MediaStream>((resolve, reject) => {
            state.answerCameraPermission = (allow) => {
              if (allow) resolve(new MediaStream());
              else reject(new DOMException("Permission denied", "NotAllowedError"));
            };
          });
        },
      } });
      HTMLVideoElement.prototype.play = async () => {};
    });
    await page.reload();
    await page.getByRole("button", { name: "Inventory", exact: true }).click();
    expect(await page.evaluate(() => (window as unknown as { cameraRequests: number }).cameraRequests)).toBe(0);

    // The click must request permission immediately, before yielding to a render or animation frame.
    const requestsAfterClick = await page.getByRole("button", { name: "Scan barcode", exact: true }).evaluate((button: HTMLButtonElement) => {
      button.click();
      return (window as unknown as { cameraRequests: number }).cameraRequests;
    });
    expect(requestsAfterClick).toBe(1);
    await expect(page.getByText("Requesting camera access. Allow access in your browser to scan barcodes.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { cameraRequests: number }).cameraRequests)).toBe(1);
    await expect(page.getByText(/Camera permission is blocked/)).not.toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { cameraDecoderStarted: boolean }).cameraDecoderStarted)).toBe(false);

    await page.evaluate((allow) => {
      (window as unknown as { answerCameraPermission: (allow: boolean) => void }).answerCameraPermission(allow);
    }, permission === "allow");
    if (permission === "allow") {
      await expect.poll(() => page.evaluate(() => (window as unknown as { cameraDecoderStarted: boolean }).cameraDecoderStarted)).toBe(true);
      await expect(page.getByRole("button", { name: "Stop scan", exact: true })).toBeVisible();
      await expect(page.getByText(/Requesting camera access/)).not.toBeVisible();
    } else {
      await expect(page.getByText(/Camera permission is blocked/)).toBeVisible();
      await expect(page.getByRole("button", { name: "Scan barcode", exact: true })).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { cameraRequests: number }).cameraRequests)).toBe(1);
    }
  });
}

test("barcode scanner explains when HTTPS is required for camera access", async ({ page }) => {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  await page.addInitScript(() => {
    Object.defineProperty(window, "isSecureContext", { value: false });
    Object.defineProperty(navigator, "mediaDevices", { value: undefined });
  });
  await page.reload();
  await page.getByRole("button", { name: "Inventory", exact: true }).click();
  await page.getByRole("button", { name: "Scan barcode", exact: true }).click();
  await expect(page.getByText("Camera access requires HTTPS or localhost. Open this site over HTTPS, then try Scan barcode again.", { exact: true })).toBeVisible();
});
