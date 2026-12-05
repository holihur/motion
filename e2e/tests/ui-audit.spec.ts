import { expect, test } from "../helpers/fixtures"
import { signIn } from "../helpers/account"

test.use({ viewport: { width: 1440, height: 900 } })

test("capture ui audit screens", async ({ page, request }) => {
  await signIn(page, request)
  await page.screenshot({ path: "/tmp/audit-home.png" })

  await page.locator("aside").getByRole("button", { name: "Settings" }).click()
  await page.getByRole("tab", { name: /Integrations/ }).click()
  await expect(page.getByText("Workspace integrations")).toBeVisible()
  await page.screenshot({ path: "/tmp/audit-integrations.png" })
  await page.getByRole("button", { name: /Git Pages publishing/ }).click()
  await expect(page.getByRole("button", { name: "All integrations" })).toBeVisible()
  await page.screenshot({ path: "/tmp/audit-integration-detail.png" })
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: /Search/ }).first().click()
  await expect(page.getByPlaceholder(/Search/).first()).toBeVisible()
  await page.screenshot({ path: "/tmp/audit-search.png" })
  await page.keyboard.press("Escape")

  await page.getByRole("button", { name: /Welcome to Motion/ }).first().click()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: "/tmp/audit-editor.png" })

  await page.goto("/ai")
  await page.waitForTimeout(1500)
  await page.screenshot({ path: "/tmp/audit-ai.png" })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/")
  await page.waitForTimeout(1200)
  await page.screenshot({ path: "/tmp/audit-mobile-home.png" })
})
